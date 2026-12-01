<?php

namespace App\Http\Requests;

class StoreUserRequest
{
    public function rules() { return ['email' => 'required|email']; }
}
