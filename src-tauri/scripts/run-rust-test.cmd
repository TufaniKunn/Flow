@echo off
setlocal
rem Cargo puts test executables under target\<profile>\build\flow\<hash>\out.
rem Windows only finds transcribe.dll and ggml.dll if their folder is on PATH.
set "RUNDIR="
for %%I in ("%~dp1..\..\..\..") do set "RUNDIR=%%~fI"
set "PATH=%RUNDIR%;%RUNDIR%\deps;%RUNDIR%\build;%PATH%"
"%~1" %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%
