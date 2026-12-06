"""Dev helper: finds the Supabase session-pooler region for a project ref without printing secrets."""
import os
import sys

import psycopg2

REF = sys.argv[1]
REGIONS = ["ap-south-1", "ap-southeast-1", "us-east-1", "us-east-2", "us-west-1", "us-west-2", "eu-west-1", "eu-west-2",
           "eu-west-3", "eu-central-1", "eu-north-1", "ap-northeast-1", "ap-northeast-2", "ap-southeast-2", "sa-east-1",
           "ca-central-1"]
pw = os.environ.get("POSTGRES_PASSWORD")
if not pw:
    sys.exit("POSTGRES_PASSWORD not in environment")
for prefix in ("aws-0", "aws-1"):
    for region in REGIONS:
        host = f"{prefix}-{region}.pooler.supabase.com"
        try:
            psycopg2.connect(host=host, port=5432, user=f"postgres.{REF}", password=pw, dbname="postgres",
                             sslmode="require", connect_timeout=6).close()
            print("OK", host)
            sys.exit(0)
        except psycopg2.OperationalError as e:
            msg = str(e).splitlines()[0][:120]
            if "tenant" not in msg.lower() and "not found" not in msg.lower():
                print(host, "->", msg)
print("no region matched")
