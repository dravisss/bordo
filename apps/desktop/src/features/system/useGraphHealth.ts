import { useEffect, useState } from 'react';
import { invokeNative } from '../../bridge/client';

type Health = { status?: string; reason?: string; error?: string };

export function useGraphHealth() {
  const [health, set] = useState({ready: false, label: 'Verificando memória local…'});
  useEffect(() => {
    let active = true;
    void invokeNative<Health>('graphitiStatus', {}, 15000).catch(() => null).then(res => {
      if (active) set({ ready: res?.status === 'connected',
        label: res?.reason || res?.error || 'Graphiti indisponível · acervo local' });
    });
    return () => { active = false; };
  }, []);
  return health;
}
