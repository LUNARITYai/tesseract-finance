import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';
import { ReceiptUpload } from './receipt-upload';

@Component({
  selector: 'app-receipt-list',
  imports: [ApiError, DatePipe, ReceiptUpload, RouterLink],
  templateUrl: './receipt-list.html',
})
export class ReceiptList {
  protected readonly receipts = inject(ReceiptsService).list();
}
