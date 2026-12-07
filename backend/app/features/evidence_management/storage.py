import os
import threading
from pathlib import Path

import requests

from app.core import config
from app.core.errors import ApiError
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


class EmergentStorage:
    """Emergent-managed object storage; keys are prefixed with the app name. No delete API exists."""
    backend = StorageBackend.EMERGENT
    PREFIX = "mplads-risk"
    _storage_key: str | None = None
    _lock = threading.Lock()

    @staticmethod
    def _url() -> str:
        base = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
        return base.rstrip("/") + "/objstore/api/v1/storage"

    @classmethod
    def _key(cls, force: bool = False) -> str:
        with cls._lock:
            if cls._storage_key and not force:
                return cls._storage_key
            r = requests.post(f"{cls._url()}/init", json={"emergent_key": config.EMERGENT_LLM_KEY}, timeout=30)
            r.raise_for_status()
            cls._storage_key = r.json()["storage_key"]
            return cls._storage_key

    def _request(self, method: str, key: str, **kw) -> requests.Response:
        url = f"{self._url()}/objects/{self.PREFIX}/{key}"
        extra = kw.pop("headers", {})
        r = requests.request(method, url, headers={"X-Storage-Key": self._key(), **extra}, **kw)
        if r.status_code == 404:  # stale storage key or missing object: refresh the key and retry once
            r = requests.request(method, url, headers={"X-Storage-Key": self._key(force=True), **extra}, **kw)
        return r

    def put(self, key: str, data: bytes) -> None:
        try:
            r = self._request("PUT", key, data=data, timeout=120, headers={"Content-Type": "application/octet-stream"})
            r.raise_for_status()
        except requests.RequestException:
            raise ApiError(503, "STORAGE_UNAVAILABLE", "File storage is temporarily unavailable. Please try again.")

    def get(self, key: str) -> bytes | None:
        try:
            r = self._request("GET", key, timeout=60)
            if r.status_code == 404:
                return None
            r.raise_for_status()
        except requests.RequestException:
            raise ApiError(503, "STORAGE_UNAVAILABLE", "File storage is temporarily unavailable. Please try again.")
        return r.content

    def delete(self, key: str) -> None:
        pass  # orphaned objects are harmless; the DB row is the source of truth


def default_store():
    if config.FILE_STORAGE_BUCKET:
        return S3Storage(config.FILE_STORAGE_BUCKET)
    if config.EMERGENT_LLM_KEY:
        return EmergentStorage()
    return LocalStorage(config.LOCAL_STORAGE_DIR)


def store_for(backend: StorageBackend):
    if backend == StorageBackend.S3:
        return S3Storage(config.FILE_STORAGE_BUCKET)
    if backend == StorageBackend.EMERGENT:
        return EmergentStorage()
    return LocalStorage(config.LOCAL_STORAGE_DIR)


def object_key(evidence_id: str, version: int) -> str:
    """Opaque key; client filenames never reach the storage path."""
    return f"evidence/{evidence_id}/v{version}"
