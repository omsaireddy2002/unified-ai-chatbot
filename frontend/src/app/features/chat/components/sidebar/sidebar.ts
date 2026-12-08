
import { Component, output } from '@angular/core';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  /** Emitted by the mobile drawer's close button. */
  readonly closed = output<void>();

  conversations = [
    'RAG architecture',
    'Leave policy question',
    'General conversation',
    'Angular learning',
  ];
}
