@echo off
rem Starts the story bible checker. The library comes from config.json (see README.md).
title NEO story bible
node "%~dp0watch.js" watch
if errorlevel 1 pause
