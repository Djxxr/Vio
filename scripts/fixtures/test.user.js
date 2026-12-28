// ==UserScript==
// @name         Vio test
// @namespace    vio
// @version      1
// @match        *://example.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// ==/UserScript==
/* global GM_setValue, GM_getValue */
GM_setValue('n', 41);
document.title = `user script ran ${GM_getValue('n') + 1}`;
