<?php

namespace App\Jobs;

use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;

class SendWelcomeEmail implements ShouldQueue, ShouldBeUnique
{
    public $tries = 3;
    public $timeout = 60;

    public function handle() {}
}
