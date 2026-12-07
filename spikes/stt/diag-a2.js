for (const v of ['win32-x64-vulkan', 'win32-x64-cuda', 'win32-x64']) {
  try { require(`@fugood/node-whisper-${v}/index.node`); console.log(v, 'OK'); }
  catch (e) { console.log(v, 'ERROR:', e.message.split('\n')[0]); }
}
