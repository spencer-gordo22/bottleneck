// @vitest-environment jsdom
// made-up names only
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Flow } from './Flow'
import type { ObjectList, ObjectType } from './types'

const list = (type: ObjectType, ...ids: string[]): ObjectList => ({ ok: true, type, objects: ids.map((id) => ({ type, id, name: `${type} ${id}` })) })

it('reads in the order work moves, buying as the other way to the steamer, and every box opens its object', () => {
  const onOpen = vi.fn()
  render(<Flow onOpen={onOpen} lists={[list('ingredient', 'pork', 'flour', 'cabbage', 'other_filling'), list('supplier', 'frozen', 'ingredients'),
    list('station', 'fold'), list('step', 'order', 'dough', 'filling', 'fold', 'steam', 'serve')]} />)
  const ways = screen.getAllByRole('list').map((ol) => [ol.previousElementSibling!.textContent,
    within(ol).getAllByRole('listitem').map((li) => within(li).getAllByRole('button').map((b) => b.textContent))])
  expect(ways).toEqual([
    ['Make your own', [['supplier ingredients'], ['ingredient pork', 'ingredient flour', 'ingredient cabbage', 'ingredient other_filling'],
      ['step dough', 'step filling'], ['step fold']]],
    ['Or buy frozen', [['supplier frozen']]],
    ['Then, either way', [['step steam'], ['step serve']]],
  ])
  fireEvent.click(screen.getByRole('button', { name: 'step fold' }))
  expect(onOpen).toHaveBeenCalledWith({ type: 'step', id: 'fold', name: 'step fold' })
})
