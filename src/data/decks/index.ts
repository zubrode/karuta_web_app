import jpPoems from './jp.json';
import esPoems from './es.json';
import refPoems from './ref.json';
import type { Poem } from '../../types/karuta';

export const allPoems: Poem[] = [
  ...(jpPoems as Poem[]),
  ...(esPoems as Poem[]),
  ...(refPoems as Poem[]),
];