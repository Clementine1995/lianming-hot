@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem WorkBuddy may put its bundled Node 22 first on PATH.
set "NODE24=D:\Program Files\nodejs\node.exe"
if not exist "%NODE24%" (
    echo Node.js 24 not found at "%NODE24%". 1>&2
    exit /b 1
)
"%NODE24%" -e "if (process.versions.node.split('.')[0] !== '24') { console.error('Expected Node.js 24, found', process.version); process.exit(1) }"
if errorlevel 1 exit /b 1
pushd "%~dp0" || exit /b 1
"%NODE24%" "pilot\daily.mjs" %*
set "result=%errorlevel%"
popd
exit /b %result%
