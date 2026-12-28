import type { ComponentType } from 'react';

/** The app for Windows is made of the same screens; `desktop/metro.js` puts its own file in place of this one. */
export const isComputer: boolean = false;

/** Settings that only a computer has. */
export const ComputerSettings: ComponentType = () => null;
