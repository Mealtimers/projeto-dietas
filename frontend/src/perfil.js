import { useEffect, useState } from 'react';
import { authApi } from './services/api';

// Quem está logado é administrador? O servidor é quem decide; a resposta fica guardada
// só para o menu não piscar de um modelo para o outro a cada troca de tela.
const CHAVE = 'dietas_perfil';
const lido = () => { try { return localStorage.getItem(CHAVE) || ''; } catch { return ''; } };

export function esquecerPerfil() { try { localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ } }

export function usePerfil() {
  const [role, setRole] = useState(lido);
  const [gerencia, setGerencia] = useState(false);
  useEffect(() => {
    let vivo = true;
    authApi.eu()
      .then((res) => {
        const r = res.data?.role || '';
        try { localStorage.setItem(CHAVE, r); } catch { /* sem armazenamento */ }
        if (vivo) { setRole(r); setGerencia(Boolean(res.data?.gerenciaAcessos)); }
      })
      .catch(() => { if (vivo) setRole((r) => r || 'desconhecido'); });   // sem resposta: segue no modelo antigo
    return () => { vivo = false; };
  }, []);
  return { admin: role === 'admin', carregado: role !== '', gerenciaAcessos: gerencia };
}
