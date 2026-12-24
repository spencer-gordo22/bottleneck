// made-up values only. renders to plain html with react-dom/server
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { DecisionLog } from './DecisionLog'
import type { Decision } from './types'

const row = (reason: string): Decision => ({ id: 4, action: 'switch_mode', role: 'owner', at: '2030-01-02 10:00:00', reason,
  status: 'applied', proposal_id: null, inputs_json: { to: 'buy' }, changes_json: {}, config_json: {}, prices_json: {},
  expected_json: { status: 'not_computed', missing: [] } })
const html = (reason: string) => renderToStaticMarkup(<DecisionLog log={[row(reason)]} role={null} onDone={() => {}} />)

it('shows the first words of a long reason, and all of it on tap', () => {
  expect(html('the made up supplier raised prices')).toMatch(/title="the made up supplier raised prices">the made up…</)
  expect(html('ran low')).toContain('<td>ran low</td>')
})
