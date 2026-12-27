// What each action sends to the server, built from the form's text fields.
import { toFractions, type ShockPercents } from './shocks'
import type { ActionName } from './types'

export const RECIPE = ['pork_g', 'cabbage_g', 'wrapper_g', 'other_filling_g'] as const
export type Fields = Record<string, string>

/** the inputs the server wants for this action, from what's typed in the form. only grams that differ from what the
 *  form opened with are sent, so saving never puts back an amount someone changed in the meantime */
export function build(action: ActionName, f: Fields, shocks: ShockPercents, start: Fields): Record<string, unknown> {
  const grams = Object.fromEntries(RECIPE.filter((k) => f[k] !== '' && f[k] !== start[k]).map((k) => [k, Number(f[k])]))
  switch (action) {
    case 'buy_machine':
      return f.also_make ? { also_make: true } : {}
    case 'switch_mode':
      return { to: f.to }
    case 'change_recipe':
      return grams
    case 'change_rule':
      return { min_pork_share: Number(f.min_pork_pct) / 100 }
    case 'order_supplies':
      return { ingredient: f.ingredient, lbs: Number(f.lbs) }
    case 'respond_to_shock': {
      const extra = f.response === 'raise_menu_price' ? { menu_price_per_dumpling: Number(f.menu_price) }
        : f.response === 'change_recipe' ? grams
          : f.response === 'switch_mode' ? { to: f.to }
            : {}
      return { shocks: toFractions(shocks), response: f.response, ...extra }
    }
    case 'propose_change':
      return { action: f.target, inputs: build(f.target as ActionName, f, shocks, start) }
    default:
      return {}
  }
}
