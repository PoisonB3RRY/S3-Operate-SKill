#!/bin/bash
set -e

echo "=== Setting up MinIO Testing Environment ==="

# Define data and config directories
WORKSPACE_DIR="/Users/nickj/FromGithub/S3-Operate-SKill"
MINIO_DATA_DIR="$WORKSPACE_DIR/minio_data"
LOG_FILE="$WORKSPACE_DIR/minio.log"

# Create data directory
mkdir -p "$MINIO_DATA_DIR"

# Ensure .gitignore ignores minio data and env files
touch "$WORKSPACE_DIR/.gitignore"
echo "minio_data/" >> "$WORKSPACE_DIR/.gitignore"
echo "*.log" >> "$WORKSPACE_DIR/.gitignore"
echo ".env" >> "$WORKSPACE_DIR/.gitignore"
echo "node_modules/" >> "$WORKSPACE_DIR/.gitignore"
# Remove duplicates from gitignore
sort -u "$WORKSPACE_DIR/.gitignore" -o "$WORKSPACE_DIR/.gitignore"

echo "Starting MinIO Server in background..."
# Locate minio
MINIO_PATH=$(which minio || echo "/opt/homebrew/bin/minio")

# Run MinIO server
$MINIO_PATH server "$MINIO_DATA_DIR" --address "127.0.0.1:9000" --console-address "127.0.0.1:9001" > "$LOG_FILE" 2>&1 &
MINIO_PID=$!

echo "MinIO started with PID: $MINIO_PID"
echo "Logs are being written to: $LOG_FILE"

# Wait for MinIO to start up
echo "Waiting for MinIO to initialize..."
sleep 3

# Check if MinIO is running
if ps -p $MINIO_PID > /dev/null; then
  echo "MinIO is running successfully!"
else
  echo "MinIO failed to start. Last log lines:"
  tail -n 20 "$LOG_FILE"
  exit 1
fi

# Write environment configuration to .env files
ENV_CONTENT="S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
S3_ENDPOINT_URL=http://127.0.0.1:9000
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true"

echo "Writing configuration to .env files..."
echo "$ENV_CONTENT" > "$WORKSPACE_DIR/.env"
mkdir -p "$WORKSPACE_DIR/.agents/skills/s3_operate/scripts"
echo "$ENV_CONTENT" > "$WORKSPACE_DIR/.agents/skills/s3_operate/scripts/.env"

echo "=== MinIO Setup Complete ==="
echo "Endpoint: http://127.0.0.1:9000"
echo "Console (UI): http://127.0.0.1:9001 (Credentials: minioadmin / minioadmin)"
echo "To stop MinIO later, run: kill $MINIO_PID"
