import { 
  S3Client, 
  ListBucketsCommand, 
  CreateBucketCommand, 
  DeleteBucketCommand, 
  ListObjectsV2Command, 
  PutObjectCommand, 
  GetObjectCommand, 
  DeleteObjectCommand 
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { parseArgs } from "node:util";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const options = {
  // Authentication & Configuration Options (Explicit inputs)
  ak: { type: "string" },
  sk: { type: "string" },
  endpoint: { type: "string" },
  region: { type: "string" },
  bucket: { type: "string" },
  
  // S3 Key and Content Options
  key: { type: "string" },
  prefix: { type: "string" },
  file: { type: "string" },
  content: { type: "string" },
  type: { type: "string" }, // content-type
  expires: { type: "string" }, // expires seconds
  
  // Security Guardrails
  "allow-env": { type: "boolean", default: false }, // Explicitly allow reading fallback from .env
  "max-size": { type: "string", default: "52428800" }, // Max download size in bytes, default 50MB (50 * 1024 * 1024)
  "path-style": { type: "string" } // Explicitly force path-style URL style ("true" or "false")
};

function printError(msg, err = null, status = "Permission Denied") {
  console.error(JSON.stringify({ 
    success: false, 
    status: status,
    error: msg, 
    details: err ? err.message : null 
  }, null, 2));
  process.exit(1);
}

function printSuccess(data) {
  console.log(JSON.stringify({ 
    success: true, 
    ...data 
  }, null, 2));
  process.exit(0);
}

const { values, positionals } = parseArgs({ options, allowPositionals: true });
const command = positionals[0];

if (!command) {
  printError("Missing command. Available commands: list-buckets, create-bucket, delete-bucket, list-objects, upload, download, delete-object, presign", null, "Bad Request");
}

// Load env ONLY if explicitly allowed by --allow-env flag
if (values["allow-env"]) {
  dotenv.config();
}

// Resolve credentials
const accessKeyId = values.ak || (values["allow-env"] ? (process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID) : null);
const secretAccessKey = values.sk || (values["allow-env"] ? (process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY) : null);
const endpoint = values.endpoint || (values["allow-env"] ? (process.env.S3_ENDPOINT_URL || process.env.AWS_ENDPOINT_URL) : null);
const region = values.region || (values["allow-env"] ? (process.env.S3_REGION || process.env.AWS_REGION) : null) || "us-east-1";

let forcePathStyle = true;
if (values["path-style"] === "true") {
  forcePathStyle = true;
} else if (values["path-style"] === "false") {
  forcePathStyle = false;
} else {
  forcePathStyle = process.env.S3_FORCE_PATH_STYLE === "true" || (process.env.S3_FORCE_PATH_STYLE !== "false" && !!endpoint);
}

// Security Check 1: Enforce explicit credentials (AK/SK)
if (!accessKeyId || !secretAccessKey) {
  printError("Access Denied: Missing S3 credentials. You must provide access key (--ak) and secret key (--sk) parameters.");
}

// Security Check 2: Enforce explicit bucket name for operations (except list-buckets)
if (command !== "list-buckets" && !values.bucket) {
  printError("Access Denied: Missing bucket name. You must specify the target bucket using --bucket parameter.");
}

const s3Config = {
  region,
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle
};

if (endpoint) {
  s3Config.endpoint = endpoint;
}

const client = new S3Client(s3Config);

async function run() {
  try {
    switch (command) {
      case "list-buckets": {
        const data = await client.send(new ListBucketsCommand({}));
        printSuccess({
          buckets: data.Buckets?.map(b => ({ name: b.Name, creationDate: b.CreationDate })) || []
        });
        break;
      }
      
      case "create-bucket": {
        await client.send(new CreateBucketCommand({ Bucket: values.bucket }));
        printSuccess({ message: `Bucket '${values.bucket}' created successfully.` });
        break;
      }
      
      case "delete-bucket": {
        await client.send(new DeleteBucketCommand({ Bucket: values.bucket }));
        printSuccess({ message: `Bucket '${values.bucket}' deleted successfully.` });
        break;
      }
      
      case "list-objects": {
        const listParams = { 
          Bucket: values.bucket,
          Prefix: values.prefix || undefined
        };
        const data = await client.send(new ListObjectsV2Command(listParams));
        printSuccess({
          bucket: values.bucket,
          prefix: values.prefix || null,
          objects: data.Contents?.map(o => ({
            key: o.Key,
            lastModified: o.LastModified,
            size: o.Size,
            eTag: o.ETag
          })) || []
        });
        break;
      }
      
      case "upload": {
        if (!values.key) printError("Missing parameter: --key", null, "Bad Request");
        
        let bodyContent;
        if (values.file) {
          const resolvedPath = path.resolve(values.file);
          if (!fs.existsSync(resolvedPath)) {
            printError(`Local file not found: ${resolvedPath}`, null, "Not Found");
          }
          bodyContent = fs.readFileSync(resolvedPath);
        } else if (values.content !== undefined) {
          bodyContent = values.content;
        } else {
          printError("Missing content source: specify either --file <path> or --content <text>", null, "Bad Request");
        }
        
        const uploadParams = {
          Bucket: values.bucket,
          Key: values.key,
          Body: bodyContent,
          ContentType: values.type || undefined
        };
        
        const response = await client.send(new PutObjectCommand(uploadParams));
        printSuccess({
          message: `Object '${values.key}' uploaded successfully to bucket '${values.bucket}'.`,
          eTag: response.ETag
        });
        break;
      }
      
      case "download": {
        if (!values.key) printError("Missing parameter: --key", null, "Bad Request");
        
        const response = await client.send(new GetObjectCommand({
          Bucket: values.bucket,
          Key: values.key
        }));
        
        // Security Check 3: Enforce maximum file size limit to prevent out-of-memory or high costs
        const contentLength = response.ContentLength || 0;
        const maxSize = parseInt(values["max-size"], 10);
        if (contentLength > maxSize) {
          printError(`Payload Too Large: Download file size (${contentLength} bytes) exceeds the max limit of ${maxSize} bytes.`, null, "Payload Too Large");
        }
        
        const streamToBuffer = (stream) => new Promise((resolve, reject) => {
          const chunks = [];
          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("error", reject);
          stream.on("end", () => resolve(Buffer.concat(chunks)));
        });
        
        const buffer = await streamToBuffer(response.Body);
        
        if (values.file) {
          const resolvedPath = path.resolve(values.file);
          fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
          fs.writeFileSync(resolvedPath, buffer);
          printSuccess({
            message: `Object '${values.key}' downloaded successfully to '${resolvedPath}'.`,
            size: buffer.length,
            contentType: response.ContentType
          });
        } else {
          const textEncoding = response.ContentType?.includes("text") || 
                               response.ContentType?.includes("json") || 
                               response.ContentType?.includes("xml") || 
                               values.key.endsWith(".txt") || 
                               values.key.endsWith(".json") || 
                               values.key.endsWith(".xml") ||
                               values.key.endsWith(".md")
                               ? "utf-8" : "base64";
          
          printSuccess({
            key: values.key,
            bucket: values.bucket,
            size: buffer.length,
            contentType: response.ContentType,
            encoding: textEncoding,
            content: buffer.toString(textEncoding)
          });
        }
        break;
      }
      
      case "delete-object": {
        if (!values.key) printError("Missing parameter: --key", null, "Bad Request");
        
        await client.send(new DeleteObjectCommand({
          Bucket: values.bucket,
          Key: values.key
        }));
        printSuccess({ message: `Object '${values.key}' deleted successfully from bucket '${values.bucket}'.` });
        break;
      }
      
      case "presign": {
        if (!values.key) printError("Missing parameter: --key", null, "Bad Request");
        
        const expiresIn = values.expires ? parseInt(values.expires, 10) : 3600;
        const signedUrl = await getSignedUrl(client, new GetObjectCommand({
          Bucket: values.bucket,
          Key: values.key
        }), { expiresIn });
        
        printSuccess({
          bucket: values.bucket,
          key: values.key,
          expiresIn,
          url: signedUrl
        });
        break;
      }
      
      default:
        printError(`Unknown command: ${command}`, null, "Bad Request");
    }
  } catch (err) {
    printError(`Execution failed for command '${command}'`, err, "Internal Error");
  }
}

run();
