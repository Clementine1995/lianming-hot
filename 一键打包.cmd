@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
call npm.cmd run release:pack
set "result=%errorlevel%"
if not "%result%"=="0" (
    echo 打包失败，请勿发布。请查看上方报错及 README.md 中的排查步骤。
) else if /i not "%~1"=="--no-pause" (
    start "" notepad.exe "data\releases\workbuddy-publish.txt"
)
popd
if /i not "%~1"=="--no-pause" pause
exit /b %result%
