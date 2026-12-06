import uuid
from datetime import date, datetime, timezone
from decimal import Decimal


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex}"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def jsonable(value):
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if hasattr(value, "value") and not isinstance(value, (str, int, float, bool)):
        return value.value
    return value


def row_dict(obj, fields: list[str]) -> dict:
    return {f: jsonable(getattr(obj, f)) for f in fields}
