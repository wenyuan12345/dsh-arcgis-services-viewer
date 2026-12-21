import { createPlugin } from './plugin.js';
import { PLUGIN_NAME } from '../shared.js';

window.__ModuleLoader__.load({
  id: PLUGIN_NAME,
  factory(require) {
    const React = require('react');
    return createPlugin(React);
  },
});
