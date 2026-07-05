---
name: s3-operate
description: Allows the LLM Agent to perform daily S3-compatible object storage operations, including listing buckets, creating/deleting buckets, uploading/downloading files, listing/deleting objects, and generating pre-signed URLs. Use this skill when you need to read, write, or manage files in an S3-compatible storage.
---

# S3 对象存储对接 Skill (支持 XSKY / 华为云 OBS 交互式访问)

该 Skill 允许智能体在中文交互环境下，引导用户提供相应参数，然后安全地使用 Node.js 客户端 CLI 访问 XSKY 或华为云 OBS 等 S3 兼容对象存储。

---

## 1. 核心人机交互流程 (Interactive Flow Guide)

当用户请求操作存储桶或对象时，你**必须**在执行任何命令前，使用**中文**与用户进行多轮对话，交互式地收集以下参数。**严禁直接使用全局默认凭证或进行无授权访问。**

### 第一步：询问产品类型
你必须以中文向用户询问其使用的对象存储产品类型：
> “您好！为了安全访问您的对象存储，请问您使用的是哪种产品？
> 1. **XSKY 统一存储**
> 2. **华为云 OBS (Object Storage Service)**”

### 第二步：根据产品引导用户输入参数
根据用户的选择，用中文引导用户提供必要的连接和鉴权信息：

*   **如果用户选择 XSKY (1)**，引导用户提供：
    1. 存储桶名称 (Bucket Name)
    2. 访问密钥 (Access Key / AK)
    3. 私有密钥 (Secret Key / SK)
    4. 访问域名/端点 (Endpoint URL, 例如 `http://xsky-endpoint.local:9000`)
*   **如果用户选择 华为云 OBS (2)**，引导用户提供：
    1. 存储桶名称 (Bucket Name)
    2. 访问密钥 (Access Key / AK)
    3. 私有密钥 (Secret Key / SK)
    4. 访问域名/端点 (Endpoint URL, 例如 `https://obs.myhuaweicloud.com`)
    5. 所在区域 (Region，例如 `cn-north-4`)

---

## 2. 命令行产品配置规范 (CLI Parameter Mapping)

收集到用户的参数后，在执行 `s3_client.js` 时需要根据产品类型设置寻址风格参数 `--path-style`：

### 规格映射表

| 桶产品类型 | 寻址风格参数 `--path-style` | 区域参数 `--region` |
| :--- | :--- | :--- |
| **XSKY 统一存储** | 必须设为 `true` (路径式寻址) | 可选（默认为 `us-east-1`） |
| **华为云 OBS** | 必须设为 `false` (虚拟主机寻址) | **必须**传入用户提供的实际 Region |

---

## 3. 命令行调用参考 (CLI Commands Reference)

所有的命令都在后台通过 `run_command` 执行，输出为标准 JSON。以下示例假定用户的输入变量为 `$AK`, `$SK`, `$ENDPOINT`, `$BUCKET`, `$REGION`：

### XSKY 调用示例
*   **列出桶内对象**：
    ```bash
    node .agents/skills/s3_operate/scripts/s3_client.js list-objects --ak "$AK" --sk "$SK" --endpoint "$ENDPOINT" --bucket "$BUCKET" --path-style "true"
    ```
*   **上传文件**：
    ```bash
    node .agents/skills/s3_operate/scripts/s3_client.js upload --ak "$AK" --sk "$SK" --endpoint "$ENDPOINT" --bucket "$BUCKET" --key "my-file.txt" --content "内容文本" --path-style "true"
    ```

### 华为云 OBS 调用示例
*   **列出桶内对象**：
    ```bash
    node .agents/skills/s3_operate/scripts/s3_client.js list-objects --ak "$AK" --sk "$SK" --endpoint "$ENDPOINT" --bucket "$BUCKET" --region "$REGION" --path-style "false"
    ```
*   **下载文件内容**：
    ```bash
    node .agents/skills/s3_operate/scripts/s3_client.js download --ak "$AK" --sk "$SK" --endpoint "$ENDPOINT" --bucket "$BUCKET" --region "$REGION" --key "my-file.txt" --path-style "false"
    ```

---

## 4. 安全防护原则
1. **防进程泄漏**：尽量引导用户以临时环境变量的形式提供鉴权信息，避免明文记录。
2. **下载体积防护**：单次下载大小默认限制为 50MB。如果智能体需要读取超大文件，必须使用 `--max-size <自定义大小字节>`。
