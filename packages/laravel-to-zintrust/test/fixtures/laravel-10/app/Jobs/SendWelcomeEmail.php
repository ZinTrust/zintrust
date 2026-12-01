<?php

namespace App\Jobs;

use Illuminate\Contracts\Queue\ShouldQueue;

class SendWelcomeEmail implements ShouldQueue
{
    public int $tries = 3;

    public function handle(): void {}
}
