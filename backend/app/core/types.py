from sqlalchemy import JSON, String
from sqlalchemy.dialects.postgresql import INET, JSONB, TSVECTOR

JSONBType = JSONB().with_variant(JSON(), "sqlite")
INETType = INET().with_variant(String(64), "sqlite")
TSVectorType = TSVECTOR().with_variant(String(), "sqlite")
