// made-up values only. renders to plain html with react-dom/server
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { DecisionLog } from './DecisionLog'
import type { Decision } from './types'

const row = (reason: string): Decision => ({ id: 4, action: 'switch_mode', role: 'owner', at: '2030-01-02 10:00:00', reason,
  status: 'applied', proposal_id: null, inputs_json: { to: 'buy' }, changes_json: {}, config_json: {}, prices_json: {},
  expected_json: { status: 'not_computed', missing: [] } })
const html = (reason: string) => renderToStaticMarkup(<DecisionLog log={[row(reason)]} role={null} onDone={() => {}} />)

it('opens the reason behind each decision', () => {
  expect(html('the made up supplier raised prices')).toMatch(/aria-label="Why decision #4\?"[^>]*title="the made up supplier raised prices">why\?</)
})
