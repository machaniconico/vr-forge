import { expect, it } from 'vitest'
import { CALCULATOR_PANELS } from '@/data/catalog'
import { calculatorFields } from './CalculatorsView'

it.each(CALCULATOR_PANELS.map(({ id }, index) => ({ id, index })))(
  'uses unique input keys in the $id tab',
  ({ index }) => {
    for (const mode of ['Euler', 'Quaternion']) {
      const keys = calculatorFields(index, { mode }).map(([key]) => key)
      expect(keys).toEqual([...new Set(keys)])
    }
  },
)
