import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { applyAppearance, loadPreferences } from './lib/preferences';

// Apply the saved theme before the first frame so a dark workspace never
// flashes a light sheet while the app boots.
applyAppearance(loadPreferences());

const target = document.getElementById('app');
if (!target) throw new Error('未找到应用挂载点 #app');

const app = mount(App, { target });

export default app;
