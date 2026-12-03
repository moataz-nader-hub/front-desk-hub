import React from 'react';
import { createRoot } from 'react-dom/client';
import { FileRouter } from '@instinct/files';
import { Shell } from './shell';
import './style.css';
// Small fills for older browsers
const G: any = globalThis;
if (!G.structuredClone) G.structuredClone = (v: any) => JSON.parse(JSON.stringify(v));
if (!Array.prototype.at) (Array.prototype as any).at = function (i: number) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; };
if (!(Array.prototype as any).findLast) (Array.prototype as any).findLast = function (f: any) { for (let i = this.length - 1; i >= 0; i--) if (f(this[i], i, this)) return this[i]; };
if (!(Promise as any).withResolvers) (Promise as any).withResolvers = function () { let resolve: any, reject: any; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };


createRoot(document.getElementById('root')!).render(<FileRouter><Shell /></FileRouter>);
