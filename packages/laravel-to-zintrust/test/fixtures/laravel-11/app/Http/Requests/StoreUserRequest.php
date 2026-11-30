<?php

namespace App\Http\Requests;

class StoreUserRequest
{
    public function rules(): array { return ['email' => 'required|email']; }
}
