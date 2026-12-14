import { createContext, useContext } from 'react';
export const ChildCtx = createContext(null);
export const useChild = () => useContext(ChildCtx);
