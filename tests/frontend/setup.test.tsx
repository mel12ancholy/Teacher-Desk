import { useLocation } from 'react-router-dom'
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from './setup'
import { Empty, LoadingState } from '@teacher-desk/ui'

function RouteProbe() {
  const location = useLocation()
  return <output data-testid="route-probe">{location.pathname + location.search}</output>
}

describe('renderWithProviders options', () => {
  it('renders initial locale en-US translations on the very first render', () => {
    renderWithProviders(
      <div>
        <Empty />
        <LoadingState />
      </div>,
      { locale: 'en-US' },
    )
    expect(screen.getByText('No data')).toBeInTheDocument()
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByText('暂无数据')).toBeNull()
  })

  it('defaults locale to zh-CN after an en-US render and honors custom initial route', () => {
    const first = renderWithProviders(<Empty />, { locale: 'en-US' })
    expect(screen.getByText('No data')).toBeInTheDocument()
    first.unmount()

    renderWithProviders(
      <div>
        <Empty />
        <RouteProbe />
      </div>,
      { route: '/custom?tab=2' },
    )
    expect(screen.getByText('暂无数据')).toBeInTheDocument()
    expect(screen.getByTestId('route-probe')).toHaveTextContent('/custom?tab=2')
  })
})
