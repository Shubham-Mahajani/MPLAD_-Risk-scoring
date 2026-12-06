from pathlib import Path

from app.core import config
from app.shared.enums import StorageBackend


class LocalStorage:
    backend = StorageBackend.LOCAL

    def __init__(self, root: str):
        self.root = Path(root).resolve()

    def _path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if self.root not in p.parents:
            raise ValueError("Invalid storage key")
        return p

    def put(self, key: str, data: bytes) -> None:
        p = self._path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def get(self, key: str) -> bytes | None:
        p = self._path(key)
        return p.read_bytes() if p.is_file() else None

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)


class S3Storage:
    backend = StorageBackend.S3

    def __init__(self, bucket: str):
        import boto3
        self.bucket, self.client = bucket, boto3.client("s3")

    def put(self, key: str, data: bytes) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data)

    def get(self, key: str) -> bytes | None:
        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.client.exceptions.NoSuchKey:
            return None

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)


def default_store():
    return S3Storage(config.FILE_STORAGE_BUCKET) if config.FILE_STORAGE_BUCKET else LocalStorage(config.LOCAL_STORAGE_DIR)


def store_for(backend: StorageBackend):
    if backend == StorageBackend.S3:
        return S3Storage(config.FILE_STORAGE_BUCKET)
    return LocalStorage(config.LOCAL_STORAGE_DIR)


def object_key(evidence_id: str, version: int) -> str:
    """Opaque key; client filenames never reach the storage path."""
    return f"evidence/{evidence_id}/v{version}"
