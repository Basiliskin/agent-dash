import type { ReactElement } from 'react';
import { CardView } from '../../card-view';

export default async function CardPage({ params }: { params: Promise<{ id: string }> }): Promise<ReactElement> {
  const { id } = await params;
  return <CardView id={id} />;
}
