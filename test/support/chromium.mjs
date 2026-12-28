// The browser of all tests. CHROMIUM_PATH names another one.
import { chromium } from 'playwright-core';

const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
// Without a UTF-8 locale Chromium drops the names of files with other letters in them.
export const launch = (options) =>
  chromium.launch({ executablePath, env: { ...process.env, LC_ALL: 'C.UTF-8' }, ...options });
