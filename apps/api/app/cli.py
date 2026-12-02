"""Admin command-line tool.

Run from apps/api:  uv run python -m app.cli --help
Commands (e.g. `employer add|list|remove <email>`) are added in Step 1.
"""

import typer

app = typer.Typer(help="Employee Management admin commands.", no_args_is_help=True)


@app.callback()
def main() -> None:
    """Admin commands for the Employee Management API."""


if __name__ == "__main__":
    app()
