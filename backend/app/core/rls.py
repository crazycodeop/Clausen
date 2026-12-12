def enable_tenant_rls_sql(table_name: str) -> str:
    """Generate PostgreSQL DDL to enable and force strict tenant isolation RLS."""
    current_org = "NULLIF(current_setting('app.current_organization_id', true), '')::uuid"
    return (
        f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;\n"
        f"ALTER TABLE {table_name} FORCE ROW LEVEL SECURITY;\n"
        f"DROP POLICY IF EXISTS tenant_isolation_{table_name} ON {table_name};\n"
        f"CREATE POLICY tenant_isolation_{table_name} ON {table_name}\n"
        "  USING (\n"
        f"    {current_org} IS NOT NULL\n"
        f"    AND organization_id = {current_org}\n"
        "  )\n"
        "  WITH CHECK (\n"
        f"    {current_org} IS NOT NULL\n"
        f"    AND organization_id = {current_org}\n"
        "  );"
    )


def disable_tenant_rls_sql(table_name: str) -> str:
    """Drop tenant isolation policy and disable RLS on downgrade."""
    return (
        f"DROP POLICY IF EXISTS tenant_isolation_{table_name} ON {table_name};\n"
        f"ALTER TABLE {table_name} NO FORCE ROW LEVEL SECURITY;\n"
        f"ALTER TABLE {table_name} DISABLE ROW LEVEL SECURITY;"
    )
