// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ReadOnlyPill, StatusBadge } from '@/features/ui/shared'

it('renders a status badge with its label', () => {
  render(<StatusBadge status="pending" />)
  expect(screen.getByText('Pending')).toBeInTheDocument()
})
it('renders the read-only indicator for viewers', () => {
  render(<ReadOnlyPill />)
  expect(screen.getByText('Read-only')).toBeInTheDocument()
})
