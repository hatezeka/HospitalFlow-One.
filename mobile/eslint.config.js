// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'web-build/*', '.expo/*', 'node_modules/*'],
  },
  {
    // Borxh teknik i njohur (W04): ekranet ngarkojne te dhenat me setState
    // brenda useEffect dhe lexojne Date.now() gjate render-it. Rregullat e
    // React Compiler mbeten te dukshme si paralajmerime derisa ekranet te
    // ndahen ne hooks te dedikuara; mos i ktheni ne "off".
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
]);
