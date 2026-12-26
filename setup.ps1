$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Install-VoxTool([string]$Package) {
    if (!(Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        throw "Install App Installer (WinGet) from the Microsoft Store, then rerun setup. Missing $Package."
    }
    Write-Host "Installing $Package via WinGet..."
    & winget.exe install --id $Package --exact --source winget
    if ($LASTEXITCODE -ne 0) { throw "WinGet failed for $Package. Check the message above." }
    $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' +
        [Environment]::GetEnvironmentVariable('Path','User') + ';' + $env:Path
}

function Find-VoxPython {
    if (Get-Command py.exe -ErrorAction SilentlyContinue) {
        try { $path = & py.exe -3.12 -c "import sys; print(sys.executable)" 2>$null } catch { $path = $null }
        if ($path -and $LASTEXITCODE -eq 0) { return $path }
    }
    foreach ($file in @("$env:LocalAppData\Programs\Python\Python312\python.exe",
                        "$env:ProgramFiles\Python312\python.exe", 'python3.12.exe', 'python.exe')) {
        $cmd = Get-Command $file -ErrorAction SilentlyContinue
        if (!$cmd -or $cmd.Source -like '*\WindowsApps\python.exe') { continue }
        & $cmd.Source -c "import sys; sys.exit(sys.version_info[:2] != (3,12))"
        if ($LASTEXITCODE -eq 0) { return $cmd.Source }
    }
}

function Test-VoxNode {
    if (!(Get-Command node.exe -ErrorAction SilentlyContinue) -or
        !(Get-Command npm.cmd -ErrorAction SilentlyContinue)) { return $false }
    & node.exe -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22 || a===22 && b>=12 ? 0 : 1)"
    return $LASTEXITCODE -eq 0
}

function Test-VoxAudio {
    foreach ($tool in 'ffmpeg.exe','ffprobe.exe') {
        if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { return $false }
        & $tool -version | Out-Null
        if ($LASTEXITCODE -ne 0) { return $false }
    }
    return $true
}

Write-Host 'Checking Python, Node.js, npm, FFmpeg and FFprobe...'
$python = Find-VoxPython
if (!$python) {
    Install-VoxTool 'Python.Python.3.12'
    $python = Find-VoxPython
    if (!$python) { throw 'Python 3.12 unavailable. Reopen your terminal and rerun setup.' }
}
if (!(Test-VoxNode)) {
    Install-VoxTool 'OpenJS.NodeJS.LTS'
    if (!(Test-VoxNode)) { throw 'Node 22.12+ and npm required. Reopen your terminal and rerun setup.' }
}
if (!(Test-VoxAudio)) {
    Install-VoxTool 'Gyan.FFmpeg'
    if (!(Test-VoxAudio)) { throw 'FFmpeg or FFprobe unavailable. Reopen your terminal and rerun setup.' }
}

Write-Host 'Installing backend dependencies...'
& $python -m venv backend\.venv
if ($LASTEXITCODE) { throw 'Could not create backend\.venv. Stop any running Vox backend first.' }
$venv = Join-Path $PSScriptRoot 'backend\.venv\Scripts\python.exe'
& $venv -m pip install --disable-pip-version-check -r requirements.txt
if ($LASTEXITCODE) { throw 'Python dependency installation failed.' }
& $venv -m pip check
if ($LASTEXITCODE) { throw 'Python dependency check failed.' }
& $venv -c "import sys; sys.path.insert(0,'backend'); import app.main"
if ($LASTEXITCODE) { throw 'Backend startup check failed.' }

Write-Host 'Installing frontend dependencies...'
& npm.cmd ci --prefix frontend --include=dev --no-audit --no-fund
if ($LASTEXITCODE) { throw 'Frontend dependency installation failed.' }

Write-Host 'Checking the frontend build...'
& npm.cmd --prefix frontend run build
if ($LASTEXITCODE) { throw 'Build failed. Check available disk space and the error above, then rerun setup.' }

if (!(Test-Path -LiteralPath '.env')) {
    [IO.File]::Copy((Join-Path $PSScriptRoot '.env.example'),(Join-Path $PSScriptRoot '.env'))
}
Write-Host 'Setup complete. If you have not already done so, replace the placeholder .env beside .env.example with the file we emailed you.'
Write-Host 'Open two new terminals here. Run .\backend.cmd and .\frontend.cmd, then open http://localhost:5173.'
