import { expect, it } from 'vitest';
import Page from './page';

it('sends the old address to the pop-up on the list', () => { expect(() => Page()).toThrow('redirect /employees?new=1'); });
