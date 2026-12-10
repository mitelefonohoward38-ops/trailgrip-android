@echo off
rem Compila TrailGrip y deja el APK en dist\TrailGrip.apk
setlocal

set "JAVA_HOME=C:\Users\datal\android-toolchain\jdk"
set "ANDROID_HOME=C:\Users\datal\android-toolchain\sdk"
set "PATH=%JAVA_HOME%\bin;%ANDROID_HOME%\platform-tools;%PATH%"

cd /d "%~dp0.."

call "C:\Users\datal\android-toolchain\gradle\bin\gradle.bat" assembleDebug --console=plain
if errorlevel 1 exit /b 1

if not exist "dist" mkdir "dist"
copy /y "app\build\outputs\apk\debug\app-debug.apk" "dist\TrailGrip.apk" >nul

echo.
echo Listo: %CD%\dist\TrailGrip.apk
exit /b 0
