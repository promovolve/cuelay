import './editor.css';
import { mountApp } from './app';

mountApp(document.getElementById('app')!, { debug: new URLSearchParams(location.search).has('debug') });
