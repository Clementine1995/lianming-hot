@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem WorkBuddy may put its bundled Node 22 first on PATH.
rem 首选执行机固定路径；缺失时依次回退到显式覆盖、nvm 符号链接和 nvm 已装的 24.x。
rem 回退只在固定路径不存在时生效，仍强制主版本 24，不放宽任何校验。
set "NODE24=D:\Program Files\nodejs\node.exe"
if not exist "%NODE24%" if defined LM_NODE24 if exist "%LM_NODE24%" set "NODE24=%LM_NODE24%"
if not exist "%NODE24%" if defined NVM_SYMLINK if exist "%NVM_SYMLINK%\node.exe" set "NODE24=%NVM_SYMLINK%\node.exe"
if not exist "%NODE24%" if defined NVM_HOME for /d %%D in ("%NVM_HOME%\v24*") do if exist "%%~fD\node.exe" set "NODE24=%%~fD\node.exe"
if not exist "%NODE24%" (
    echo Node.js 24 not found at "%NODE24%". Set LM_NODE24 to a Node 24 executable. 1>&2
    exit /b 1
)
"%NODE24%" -e "if (process.versions.node.split('.')[0] !== '24') { console.error('Expected Node.js 24, found', process.version); process.exit(1) }"
if errorlevel 1 exit /b 1
pushd "%~dp0" || exit /b 1
"%NODE24%" "pilot\daily.mjs" %*
set "result=%errorlevel%"
popd
exit /b %result%
