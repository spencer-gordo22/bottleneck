// @vitest-environment jsdom
// what people type, and names and values from the server, only ever show as text. made-up values
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import { DecisionLog } from './DecisionLog'
import { WhatChanged } from './Decisions'
import { ObjectPanel } from './Shop'
import type { ActionResult, Decision, ObjectDetail } from './types'

afterEach(cleanup)
const nothing = () => {}

const decision = (text: string): Decision => ({ id: 4, action: 'propose_change', role: 'prep_cook', at: '2030-01-02 10:00:00', reason: text,
  status: 'proposed', proposal_id: null, inputs_json: { action: 'order_supplies', inputs: { lbs: 2, ingredient: text } }, changes_json: {},
  config_json: {}, prices_json: {}, expected_json: { status: 'not_computed', missing: [] }, proposal_status: 'proposed' })
const object = (type: ObjectDetail['type'], text: string): ObjectDetail => ({ ok: true, type, id: '4', name: text, links_out: [], links_in: [], actions: [],
  properties: [{ key: 'made_up', value: text, unit: '', source: text, kind: 'assumed' }],
  history: [{ id: 4, action: 'propose_change', role: 'prep_cook', at: '2030-01-02 10:00:00', reason: text, status: 'proposed', link_name: 'changed', properties: {} }] })

for (const text of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)">x</a>']) {
  /** it's there to read, and made no element of its own */
  const plain = (box: HTMLElement, times: number) => {
    expect(box.textContent!.split(text)).toHaveLength(times + 1)
    expect(box.querySelectorAll('script, img, a')).toHaveLength(0)
  }

  it(`the log and its popover show ${text} as text`, async () => {
    const { container } = render(<DecisionLog log={[decision(text)]} role="owner" onDone={nothing} />)
    plain(container, 1) // what was suggested
    const why = screen.getByRole('button', { name: 'Why? Decision #4' })
    expect(why.title).toBe(text)
    await userEvent.click(why)
    expect(screen.getByRole('note').textContent).toBe(text)
    plain(container, 2)
  })

  it(`the side panel shows ${text} as text`, () => {
    const panel = (type: ObjectDetail['type']) =>
      render(<ObjectPanel now={{ mode: 'make', labor_mode: 'hand' }} d={object(type, text)} log={[decision(text)]} role="owner" onOpen={nothing} onAct={nothing} />).container
    plain(panel('decision'), 4) // the suggestion, the reason, a value and its source
    plain(panel('shop'), 4) // the name, a value and its source, the reason under "Decisions about it"
  })

  it(`the "what changed" chips show ${text} as text`, () => {
    const r: ActionResult = { ok: true, decision_id: 4, status: 'applied', changes: {}, expected: { status: 'not_computed', missing: [] },
      changed: [{ type: 'shop', id: 'shop', name: text, values: [{ key: text, old: text, new: text }] }] }
    plain(render(<WhatChanged r={r} assumptions={{}} onOpen={nothing} />).container, 4)
  })
}

it('a reason can only link to a web page', async () => {
  const text = 'javascript://%0aalert(1) data://text/html,x https://a.test/"onclick="alert(1) <b>http://b.test</b>'
  render(<DecisionLog log={[decision(text)]} role={null} onDone={nothing} />)
  await userEvent.click(screen.getByRole('button', { name: 'Why? Decision #4' }))
  expect(screen.getByRole('note').textContent).toBe(text)
  const links = screen.getAllByRole('link')
  expect(links.map((a) => a.getAttribute('href')!.split('test')[0])).toEqual(['https://a.', 'http://b.'])
  expect(links.flatMap((a) => a.getAttributeNames())).toEqual(['href', 'href']) // no onclick
})
