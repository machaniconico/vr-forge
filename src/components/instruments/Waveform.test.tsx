import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Waveform } from './Waveform'

it('places both disparity labels outside the plotted range and includes units', () => {
  const points = [{ x: 0.15, y: 21.64 }, { x: 2.5, y: -0.98 }]
  const svg = renderToStaticMarkup(<Waveform points={points} label="距離" unit="deg" />)
  const ys = svg.match(/points="([^"]+)"/)![1].split(' ').map(pair => Number(pair.split(',')[1]))
  const labels = Array.from(svg.matchAll(/<text [^>]*y="([\d.]+)"[^>]*>([^<]+)<\/text>/g))
  expect(labels.slice(0, 2).map(match => match[2])).toEqual(['21.64 deg', '-0.98 deg'])
  expect(Number(labels[0][1]) + 5).toBeLessThan(Math.min(...ys))
  expect(Number(labels[1][1]) - 13).toBeGreaterThan(Math.max(...ys))
})
