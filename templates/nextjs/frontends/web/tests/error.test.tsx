// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ErrorPage from '../src/app/error';

test('lets the user retry a failed render', () => {
  const retry = vi.fn();
  render(<ErrorPage retry={retry} />);
  expect(screen.getByRole('alert').textContent).toContain('Could not load');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});
