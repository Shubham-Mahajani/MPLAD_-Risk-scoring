from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String, Table
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.shared.base import new_id, utcnow
from app.shared.enums import Role, db_enum

user_jurisdictions = Table(
    "user_jurisdictions",
    Base.metadata,
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("jurisdiction_id", ForeignKey("jurisdictions.id"), primary_key=True),
)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(40), primary_key=True, default=lambda: new_id("usr"))
    auth_provider_user_id: Mapped[str] = mapped_column(String(100), unique=True)
    email: Mapped[str | None] = mapped_column(String(320), index=True)
    display_name: Mapped[str | None] = mapped_column(String(200))
    role: Mapped[Role | None] = mapped_column(db_enum(Role, "user_role"))
    agency_id: Mapped[str | None] = mapped_column(ForeignKey("implementing_agencies.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    auth_env: Mapped[str] = mapped_column(String(10), default="preview")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    jurisdictions = relationship("Jurisdiction", secondary=user_jurisdictions, lazy="selectin")
    agency = relationship("ImplementingAgency", lazy="joined")
