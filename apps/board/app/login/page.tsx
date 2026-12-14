import { Suspense, type ReactElement } from 'react';
import { LoginForm } from './login-form';
import './login.css';

export default function LoginPage(): ReactElement {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
