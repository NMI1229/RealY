// Puts everything into one file you can drop into the Hub folder. usage: node build.js
'use strict';
const fs = require('node:fs'), path = require('node:path');
const src = f => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8').replace(/\r\n/g, '\n').replace(/\nif \(typeof module !== 'undefined'[^\n]*\n?$/, '\n');
const version = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
const head = `@echo off
rem RealY ${version} - real answers on Y, for RL Career Hub. Free and open source (MIT).
rem Put this file next to "RL Career Hub.exe" and double-click it to play.
rem It changes no game files. Everything below the marker is the whole mod in readable JavaScript.
setlocal
title RealY
cd /d "%~dp0"
if not exist "RL Career Hub.exe" goto :lost
set "ELECTRON_RUN_AS_NODE=1"
set "REALY_FILE=%~f0"
"RL Career Hub.exe" -e "const s=require('fs').readFileSync(process.env.REALY_FILE,'utf8');(0,eval)(s.slice(s.indexOf('/*REALY'+':CODE*/')))"
if errorlevel 1 pause
exit /b
:lost
echo.
echo   This file belongs in the RL Career Hub folder, next to "RL Career Hub.exe".
echo   Move it there and start it again.
echo.
pause
exit /b 1
`;
const css = src('ui.css').trim();
if (/`|\$\{|\\/.test(css)) throw Error('the css needs escaping');
const body = ['/*REALY:CODE*/', `var REALY_VERSION = ${JSON.stringify(version)};`, 'var REALY_CSS = `' + css + '`;', src('brain.js'), src('ai.js'), src('main.js'), src('ui.js'), src('loader.js')].join('\n');
const all = (head + body).replace(/\n/g, '\r\n');
if (/[^\x00-\x7f]/.test(head)) throw Error('the start of the file must stay plain ASCII');
if (all.indexOf('/*REALY:CODE*/') !== all.lastIndexOf('/*REALY:CODE*/')) throw Error('the marker must exist once');
new Function(body.replace(/^\/\*REALY:CODE\*\/\n/, '')); // syntax check
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'RealY.cmd'), all);
console.log(`dist/RealY.cmd ${version}, ${(all.length / 1024).toFixed(0)} KB`);
