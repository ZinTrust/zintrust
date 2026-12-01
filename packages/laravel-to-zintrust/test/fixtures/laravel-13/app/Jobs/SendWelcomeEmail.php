<?php

namespace App\Jobs;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\Attributes\Tries;

#[Tries(3)]
class SendWelcomeEmail implements ShouldQueue
{
    public function handle(): void {}
}
