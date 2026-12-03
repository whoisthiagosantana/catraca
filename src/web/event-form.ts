// Partes de página comuns à criação e à gestão de eventos.
import type { EventInput, EventState } from '../domain/events.ts';
import { MAX_TEXT } from '../domain/limits.ts';
import { html } from './html.ts';
import type { Html } from './html.ts';

export const stateLabels: Record<EventState, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export function eventFields(values: EventInput): Html {
  return html`<label>Nome <input name="name" value="${values.name}" maxlength="${MAX_TEXT}" required></label>
    <label>Início (horário de Brasília) <input name="startsAt" type="datetime-local" value="${values.startsAt}" required></label>
    <label>Local <input name="venue" value="${values.venue}" maxlength="${MAX_TEXT}" required></label>
    <label>Lotação <input name="capacity" inputmode="numeric" value="${values.capacity}" required></label>
    <label>Preço (R$) <input name="price" inputmode="decimal" value="${values.price}" required></label>`;
}
