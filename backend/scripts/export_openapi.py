"""Write the OpenAPI schema to a file without running a server (used for TypeScript client generation).

python -m scripts.export_openapi [output_path]      # default: openapi.json
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path


def main() -> None:
    os.environ.setdefault("API_DOCS_ENABLED", "true")
    from app.main import create_app

    output = Path(sys.argv[1] if len(sys.argv) > 1 else "openapi.json")
    output.write_text(json.dumps(create_app().openapi(), ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OpenAPI schema written to {output}")


if __name__ == "__main__":
    main()
