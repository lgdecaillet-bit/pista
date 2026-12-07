const { loadModule } = require('@fugood/whisper.node/lib/binding');
(async () => {
  for (const v of process.argv.slice(2)) {
    try {
      const m = await loadModule(v);
      console.log(v, 'cargado; claves:', Object.keys(m).slice(0, 12).join(','));
      if (m.getSystemInfo) console.log('  info:', m.getSystemInfo?.());
    } catch (e) { console.log(v, 'ERROR', e.message); }
  }
})();
