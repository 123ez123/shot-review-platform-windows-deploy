@echo off
setlocal
cd /d "%~dp0"

echo === 星卡梦分镜台 启动器 ===
echo.
echo 当前项目目录：
echo   %cd%
echo.
echo 启动后访问：
echo   本机：http://localhost:5177
echo   局域网：http://^<本机IP^>:5177
echo.
echo 这个窗口是平台启动器，请不要关闭。
echo 管理员菜单里的“系统控制 / 请求重启后端”需要通过这个启动器执行。
echo.

npm run dev

echo.
echo 启动器已退出。
pause
