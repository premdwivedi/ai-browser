# Installing uv on Windows

`uv` is a fast Python package installer and resolver. Here are several ways to install it on Windows.

## Option 1: Install via pip (Easiest)

If you have Python and pip installed:

```bash
pip install uv
```

Then verify:
```bash
uv --version
```

## Option 2: PowerShell Install Script

Open PowerShell (not Git Bash) and run:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

This will install uv to your user directory. You may need to restart your terminal after installation.

## Option 3: Manual Download

1. Go to: https://github.com/astral-sh/uv/releases
2. Download `uv-x86_64-pc-windows-msvc.zip` (or the appropriate version)
3. Extract the zip file
4. Add the extracted directory to your PATH, or copy `uv.exe` to a directory already in your PATH

## Option 4: Using pipx (if you have pipx)

```bash
pipx install uv
```

## After Installation

1. **Restart your terminal** (close and reopen Git Bash/PowerShell)
2. Verify installation:
   ```bash
   uv --version
   ```
3. Continue with claude-post setup:
   ```bash
   cd claude-post
   uv venv
   source .venv/bin/activate  # Git Bash
   # Or: .venv\Scripts\activate  # CMD/PowerShell
   uv pip install -e .
   ```

## Troubleshooting

### "uv: command not found" after installation

1. **Restart your terminal** - PATH changes require a new terminal session
2. **Check PATH**: Make sure the uv installation directory is in your PATH
3. **Use full path**: Try using the full path to uv.exe:
   ```bash
   C:\Users\YourName\.cargo\bin\uv.exe --version
   ```

### Installation fails

If pip installation fails, try:
```bash
python -m pip install --upgrade pip
python -m pip install uv
```


