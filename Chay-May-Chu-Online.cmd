@echo off
chcp 65001 >nul
title Ma Soi Tu Khoa - May Chu Phong Online (Cong 8788)
cd /d "%~dp0"
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
echo ==============================================================
echo   MA SOI TU KHOA - MAY CHU PHONG ONLINE DANG KHOI DONG...
echo   - Tren may tinh nay: http://127.0.0.1:8788
echo   - Cung mang Wi-Fi  : Xem dong http://192.168.x.x:8788 ben duoi
echo   (Giu cua so nay mo trong luc choi Phong Online)
echo ==============================================================
call npx.cmd wrangler dev --ip 0.0.0.0 --port 8788
pause
