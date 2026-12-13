import { describe, expect, it } from 'vitest';
import { presetFromHash } from '../ui/Settings';

describe('targets link', () => {
  it('reads goal and numbers, ignores junk', () => {
    expect(presetFromHash('#/settings?targets=goal:maintain,kcal:3200,protein:210,carbs:410,fat:80,fibre:35'))
      .toEqual({ goal: 'maintain', kcal: 3200, protein: 210, carbs: 410, fat: 80, fibre: 35 });
    expect(presetFromHash('#/settings?targets=kj:8368,goal:bulk,sodium:5')).toEqual({ kcal: 2000 });
    expect(presetFromHash('#/settings')).toBeNull();
  });
});
