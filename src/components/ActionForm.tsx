'use client';

import { startTransition, useActionState, type ComponentProps, type ReactNode, type SubmitEvent } from 'react';
import type { FormAction } from '@/actions';

/** Formulario de una Server Action. Conserva lo escrito si hay un error, y también funciona sin JavaScript. */
export function ActionForm({ action, fixed, children, ...form }: Omit<ComponentProps<'form'>, 'action'> & {
  action: FormAction; fixed?: ReactNode; // "fixed" se conserva si la acción sustituye el contenido
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
    startTransition(() => dispatch(data));
  };
  return (
    <form {...form} action={dispatch} onSubmit={submit} aria-busy={pending}>
      {state.error && <p className="alerta fallo" role="alert">{state.error}</p>}
      {fixed}
      {state.view ?? children}
    </form>
  );
}
