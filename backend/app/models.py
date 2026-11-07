from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


ROLES = ("admin", "tecnico", "lettura")
ASSET_STATUSES = ("magazzino", "in_uso", "in_riparazione", "dismesso")


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    role: Mapped[str] = mapped_column(String(20), default="lettura")
    password_hash: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)  # vuoto per gli account SSO
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # per il futuro accesso con Office 365 / Active Directory: provider ("local", "entra", "ldap") e identificativo esterno
    auth_provider: Mapped[str] = mapped_column(String(20), default="local")
    external_id: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    token_version: Mapped[int] = mapped_column(Integer, default=1)  # cambia al reset password: invalida le sessioni
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_login: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class Technician(Base):
    __tablename__ = "technicians"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)


class Client(Base):
    __tablename__ = "clients"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    technician_id: Mapped[Optional[int]] = mapped_column(ForeignKey("technicians.id"), nullable=True)
    link_mon: Mapped[str] = mapped_column(String(300), default="")
    link_sp: Mapped[str] = mapped_column(String(300), default="")
    link_pw: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(12), default="attivo")  # attivo | dismesso
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    technician: Mapped[Optional[Technician]] = relationship()

    @property
    def full(self) -> str:
        return f"{self.code}-{self.name}"


class Host(Base):
    __tablename__ = "hosts"
    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(30))
    ilo_gen: Mapped[int] = mapped_column(Integer)
    ilo_release: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(12), default="attivo")
    client: Mapped[Client] = relationship()

    @property
    def ilo(self) -> str:
        return f"iLO {self.ilo_gen} {self.ilo_release}"


class Installation(Base):
    __tablename__ = "installations"
    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    vendor: Mapped[str] = mapped_column(String(40), index=True)
    product: Mapped[str] = mapped_column(String(80))
    version: Mapped[str] = mapped_column(String(60))
    server: Mapped[str] = mapped_column(String(60))
    tipo: Mapped[str] = mapped_column(String(2), default="HW")  # HW | VM
    host: Mapped[str] = mapped_column(String(60), default="")
    runs_on: Mapped[str] = mapped_column(String(60), default="")
    cluster: Mapped[str] = mapped_column(String(60), default="")
    status: Mapped[str] = mapped_column(String(12), default="attivo")
    client: Mapped[Client] = relationship()


class Activity(Base):
    __tablename__ = "activities"
    id: Mapped[int] = mapped_column(primary_key=True)
    client_id: Mapped[int] = mapped_column(ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    first: Mapped[str] = mapped_column(String(60))
    last: Mapped[str] = mapped_column(String(60))
    desc: Mapped[str] = mapped_column(Text)
    day: Mapped[str] = mapped_column(String(10))  # AAAA-MM-GG
    link: Mapped[str] = mapped_column(String(300), default="")
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    client: Mapped[Client] = relationship()


class CatalogItem(Base):
    __tablename__ = "catalog_items"
    __table_args__ = (UniqueConstraint("vendor", "kind", "name_key", name="uq_catalog"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    vendor: Mapped[str] = mapped_column(String(40), index=True)
    kind: Mapped[str] = mapped_column(String(8))  # asset | fw
    name: Mapped[str] = mapped_column(String(60))
    name_key: Mapped[str] = mapped_column(String(60))  # minuscolo, per evitare doppioni
    builtin: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)


class Asset(Base):
    """Asset fisico con ciclo di vita (come in Snipe-IT): tag, seriale, stato, assegnazione, garanzia."""
    __tablename__ = "assets"
    id: Mapped[int] = mapped_column(primary_key=True)
    tag: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    vendor: Mapped[str] = mapped_column(String(40), index=True)
    model: Mapped[str] = mapped_column(String(80))
    serial: Mapped[str] = mapped_column(String(80), default="")
    status: Mapped[str] = mapped_column(String(20), default="magazzino", index=True)
    client_id: Mapped[Optional[int]] = mapped_column(ForeignKey("clients.id"), nullable=True, index=True)
    location: Mapped[str] = mapped_column(String(120), default="")
    purchase_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    warranty_end: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
    client: Mapped[Optional[Client]] = relationship()


class AssetEvent(Base):
    __tablename__ = "asset_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    user_email: Mapped[str] = mapped_column(String(200), default="")
    action: Mapped[str] = mapped_column(String(20))  # creato | stato | modificato
    from_status: Mapped[str] = mapped_column(String(20), default="")
    to_status: Mapped[str] = mapped_column(String(20), default="")
    client_code: Mapped[str] = mapped_column(String(12), default="")
    note: Mapped[str] = mapped_column(Text, default="")


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    user_email: Mapped[str] = mapped_column(String(200), default="")
    action: Mapped[str] = mapped_column(String(40))
    entity: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str] = mapped_column(String(60), default="")
    detail: Mapped[str] = mapped_column(Text, default="")
