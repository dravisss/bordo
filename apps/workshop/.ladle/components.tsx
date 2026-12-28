import React from 'react';
import '@bordo/design-tokens/tokens.css';

export const Provider = ({ children }: { children: React.ReactNode }) => (
  <div className="min-h-screen bg-background text-foreground p-6">{children}</div>
);
