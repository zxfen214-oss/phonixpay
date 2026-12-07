export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      admin_payouts: {
        Row: {
          admin_profile_id: string
          amount_crs: number
          amount_local: number
          created_at: string
          id: string
          profile_id: string
          reason: string
          refund_transaction_id: string | null
          refunded_at: string | null
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          admin_profile_id: string
          amount_crs: number
          amount_local: number
          created_at?: string
          id?: string
          profile_id: string
          reason: string
          refund_transaction_id?: string | null
          refunded_at?: string | null
          transaction_id: string
        }
        Update: {
          admin_profile_id?: string
          amount_crs?: number
          amount_local?: number
          created_at?: string
          id?: string
          profile_id?: string
          reason?: string
          refund_transaction_id?: string | null
          refunded_at?: string | null
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_payouts_admin_profile_id_fkey"
            columns: ["admin_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_payouts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      api_payments: {
        Row: {
          amount: number
          checkout_id: string
          completed_at: string | null
          created_at: string
          currency: string
          expires_at: string | null
          id: string
          metadata: Json | null
          payer_name: string | null
          payer_profile_id: string | null
          payment_reference: string
          server_verified_at: string | null
          status: string
          webhook_sent: boolean
          webhook_url: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          checkout_id: string
          completed_at?: string | null
          created_at?: string
          currency?: string
          expires_at?: string | null
          id?: string
          metadata?: Json | null
          payer_name?: string | null
          payer_profile_id?: string | null
          payment_reference: string
          server_verified_at?: string | null
          status?: string
          webhook_sent?: boolean
          webhook_url?: string | null
        }
        Update: {
          amount?: number
          checkout_id?: string
          completed_at?: string | null
          created_at?: string
          currency?: string
          expires_at?: string | null
          id?: string
          metadata?: Json | null
          payer_name?: string | null
          payer_profile_id?: string | null
          payment_reference?: string
          server_verified_at?: string | null
          status?: string
          webhook_sent?: boolean
          webhook_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "api_payments_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: false
            referencedRelation: "checkouts"
            referencedColumns: ["id"]
          },
        ]
      }
      banks: {
        Row: {
          api_key: string
          bank_name: string
          created_at: string
          cvv: string | null
          daily_income: number
          expiry_date: string | null
          id: string
          imported_balance: number
          is_active: boolean
          is_imported: boolean
          profile_id: string
          secret_key: string | null
        }
        ComputedFields: never
        Insert: {
          api_key: string
          bank_name: string
          created_at?: string
          cvv?: string | null
          daily_income?: number
          expiry_date?: string | null
          id?: string
          imported_balance?: number
          is_active?: boolean
          is_imported?: boolean
          profile_id: string
          secret_key?: string | null
        }
        Update: {
          api_key?: string
          bank_name?: string
          created_at?: string
          cvv?: string | null
          daily_income?: number
          expiry_date?: string | null
          id?: string
          imported_balance?: number
          is_active?: boolean
          is_imported?: boolean
          profile_id?: string
          secret_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "banks_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      business_employees: {
        Row: {
          amount: number
          business_profile_id: string
          created_at: string
          employee_profile_id: string
          employee_username: string
          frequency: string
          id: string
          is_active: boolean
          last_paid_at: string | null
          role_title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business_profile_id: string
          created_at?: string
          employee_profile_id: string
          employee_username: string
          frequency?: string
          id?: string
          is_active?: boolean
          last_paid_at?: string | null
          role_title?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          business_profile_id?: string
          created_at?: string
          employee_profile_id?: string
          employee_username?: string
          frequency?: string
          id?: string
          is_active?: boolean
          last_paid_at?: string | null
          role_title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_employees_business_profile_id_fkey"
            columns: ["business_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_employees_employee_profile_id_fkey"
            columns: ["employee_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      card_products: {
        Row: {
          benefits: string
          cashback_percent: number
          discount_percent: number
          id: string
          is_active: boolean
          name: string
          network: string
          price_usd: number
          region: string
        }
        ComputedFields: never
        Insert: {
          benefits?: string
          cashback_percent?: number
          discount_percent?: number
          id: string
          is_active?: boolean
          name: string
          network?: string
          price_usd?: number
          region: string
        }
        Update: {
          benefits?: string
          cashback_percent?: number
          discount_percent?: number
          id?: string
          is_active?: boolean
          name?: string
          network?: string
          price_usd?: number
          region?: string
        }
        Relationships: []
      }
      cards: {
        Row: {
          balance: number
          card_number: string
          cardholder_name: string
          cashback_crs: number
          color: string
          created_at: string
          cvv: string
          discounted_crs: number
          expiry_month: string
          expiry_year: string
          id: string
          is_active: boolean
          is_imported: boolean
          last_spent_at: string | null
          nickname: string | null
          payments_count: number
          product_id: string | null
          profile_id: string
          spent_crs: number
          type: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          card_number: string
          cardholder_name: string
          cashback_crs?: number
          color: string
          created_at?: string
          cvv: string
          discounted_crs?: number
          expiry_month: string
          expiry_year: string
          id?: string
          is_active?: boolean
          is_imported?: boolean
          last_spent_at?: string | null
          nickname?: string | null
          payments_count?: number
          product_id?: string | null
          profile_id: string
          spent_crs?: number
          type: string
        }
        Update: {
          balance?: number
          card_number?: string
          cardholder_name?: string
          cashback_crs?: number
          color?: string
          created_at?: string
          cvv?: string
          discounted_crs?: number
          expiry_month?: string
          expiry_year?: string
          id?: string
          is_active?: boolean
          is_imported?: boolean
          last_spent_at?: string | null
          nickname?: string | null
          payments_count?: number
          product_id?: string | null
          profile_id?: string
          spent_crs?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "cards_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "card_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cards_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      checking_accounts: {
        Row: {
          account_name: string
          account_number: string
          created_at: string
          currency: string
          iban: string
          id: string
          is_active: boolean
          profile_id: string
          routing_number: string
          swift_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          created_at?: string
          currency?: string
          iban: string
          id?: string
          is_active?: boolean
          profile_id: string
          routing_number: string
          swift_code: string
          updated_at?: string
        }
        Update: {
          account_name?: string
          account_number?: string
          created_at?: string
          currency?: string
          iban?: string
          id?: string
          is_active?: boolean
          profile_id?: string
          routing_number?: string
          swift_code?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "checking_accounts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_payments: {
        Row: {
          amount: number
          card_last_four: string
          card_type: string
          checkout_id: string
          created_at: string
          id: string
          payer_name: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          card_last_four: string
          card_type: string
          checkout_id: string
          created_at?: string
          id?: string
          payer_name?: string | null
          status?: string
        }
        Update: {
          amount?: number
          card_last_four?: string
          card_type?: string
          checkout_id?: string
          created_at?: string
          id?: string
          payer_name?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_payments_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: false
            referencedRelation: "checkouts"
            referencedColumns: ["id"]
          },
        ]
      }
      checkouts: {
        Row: {
          bg_color: string
          billing_frequency: string | null
          button_color: string
          button_text: string
          button_text_color: string
          category: string
          checkout_code: string
          created_at: string
          currency: string
          custom_css: string | null
          custom_html: string | null
          gpay_checkout_url: string | null
          id: string
          is_active: boolean
          payment_methods: NonNullable<Json>
          price: number
          product_image_url: string | null
          product_name: string
          profile_id: string
          redirect_url: string | null
          store_logo_url: string | null
          store_name: string
          stripe_checkout_url: string | null
          webhook_url: string | null
        }
        ComputedFields: never
        Insert: {
          bg_color?: string
          billing_frequency?: string | null
          button_color?: string
          button_text?: string
          button_text_color?: string
          category?: string
          checkout_code: string
          created_at?: string
          currency?: string
          custom_css?: string | null
          custom_html?: string | null
          gpay_checkout_url?: string | null
          id?: string
          is_active?: boolean
          payment_methods?: NonNullable<Json>
          price: number
          product_image_url?: string | null
          product_name: string
          profile_id: string
          redirect_url?: string | null
          store_logo_url?: string | null
          store_name?: string
          stripe_checkout_url?: string | null
          webhook_url?: string | null
        }
        Update: {
          bg_color?: string
          billing_frequency?: string | null
          button_color?: string
          button_text?: string
          button_text_color?: string
          category?: string
          checkout_code?: string
          created_at?: string
          currency?: string
          custom_css?: string | null
          custom_html?: string | null
          gpay_checkout_url?: string | null
          id?: string
          is_active?: boolean
          payment_methods?: NonNullable<Json>
          price?: number
          product_image_url?: string | null
          product_name?: string
          profile_id?: string
          redirect_url?: string | null
          store_logo_url?: string | null
          store_name?: string
          stripe_checkout_url?: string | null
          webhook_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checkouts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      club_tariffs: {
        Row: {
          created_at: string
          from_club: string
          id: string
          rate: number
          to_club: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_club: string
          id?: string
          rate?: number
          to_club: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          from_club?: string
          id?: string
          rate?: number
          to_club?: string
          updated_at?: string
        }
        Relationships: []
      }
      connections: {
        Row: {
          app_name: string
          app_url: string | null
          connection_token: string
          created_at: string
          id: string
          last_used_at: string | null
          profile_id: string
          revoked_at: string | null
          scopes: string[]
        }
        ComputedFields: never
        Insert: {
          app_name: string
          app_url?: string | null
          connection_token: string
          created_at?: string
          id?: string
          last_used_at?: string | null
          profile_id: string
          revoked_at?: string | null
          scopes?: string[]
        }
        Update: {
          app_name?: string
          app_url?: string | null
          connection_token?: string
          created_at?: string
          id?: string
          last_used_at?: string | null
          profile_id?: string
          revoked_at?: string | null
          scopes?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "connections_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crs_currency_managers: {
        Row: {
          assigned_at: string
          assigned_by: string
          is_active: boolean
          profile_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by: string
          is_active?: boolean
          profile_id: string
          updated_at?: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string
          is_active?: boolean
          profile_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crs_currency_managers_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crs_currency_managers_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crs_currency_operations: {
        Row: {
          amount_crs: number
          amount_local: number
          created_at: string
          id: string
          manager_profile_id: string
          operation_type: string
          reason: string
          target_profile_id: string | null
          transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_crs?: number
          amount_local?: number
          created_at?: string
          id?: string
          manager_profile_id: string
          operation_type: string
          reason: string
          target_profile_id?: string | null
          transaction_id?: string | null
        }
        Update: {
          amount_crs?: number
          amount_local?: number
          created_at?: string
          id?: string
          manager_profile_id?: string
          operation_type?: string
          reason?: string
          target_profile_id?: string | null
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crs_currency_operations_manager_profile_id_fkey"
            columns: ["manager_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crs_currency_operations_target_profile_id_fkey"
            columns: ["target_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crs_currency_treasury: {
        Row: {
          available_crs: number
          id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          available_crs?: number
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          available_crs?: number
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crs_currency_treasury_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      loans: {
        Row: {
          amount_crs: number
          amount_local: number
          created_at: string
          credit_score_at_issue: number
          id: string
          profile_id: string
          repaid_at: string | null
          repaid_crs: number
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_crs: number
          amount_local: number
          created_at?: string
          credit_score_at_issue?: number
          id?: string
          profile_id: string
          repaid_at?: string | null
          repaid_crs?: number
          status?: string
        }
        Update: {
          amount_crs?: number
          amount_local?: number
          created_at?: string
          credit_score_at_issue?: number
          id?: string
          profile_id?: string
          repaid_at?: string | null
          repaid_crs?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "loans_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_type: string
          api_key: string | null
          avatar_url: string | null
          balance: number
          club_name: string
          created_at: string
          id: string
          passcode: string | null
          password: string | null
          preferred_currency: string
          roblox_user_id: number | null
          roblox_username: string | null
          salary_amount: number
          salary_frequency: string
          updated_at: string
          user_id: string | null
          username: string
          verification_method: string | null
        }
        ComputedFields: never
        Insert: {
          account_type?: string
          api_key?: string | null
          avatar_url?: string | null
          balance?: number
          club_name: string
          created_at?: string
          id?: string
          passcode?: string | null
          password?: string | null
          preferred_currency?: string
          roblox_user_id?: number | null
          roblox_username?: string | null
          salary_amount?: number
          salary_frequency?: string
          updated_at?: string
          user_id?: string | null
          username: string
          verification_method?: string | null
        }
        Update: {
          account_type?: string
          api_key?: string | null
          avatar_url?: string | null
          balance?: number
          club_name?: string
          created_at?: string
          id?: string
          passcode?: string | null
          password?: string | null
          preferred_currency?: string
          roblox_user_id?: number | null
          roblox_username?: string | null
          salary_amount?: number
          salary_frequency?: string
          updated_at?: string
          user_id?: string | null
          username?: string
          verification_method?: string | null
        }
        Relationships: []
      }
      promotion_redemptions: {
        Row: {
          bonus_amount: number
          checkout_id: string | null
          id: string
          profile_id: string
          promo_code: string
          redeemed_at: string
          redeemer_name: string | null
        }
        ComputedFields: never
        Insert: {
          bonus_amount: number
          checkout_id?: string | null
          id?: string
          profile_id: string
          promo_code: string
          redeemed_at?: string
          redeemer_name?: string | null
        }
        Update: {
          bonus_amount?: number
          checkout_id?: string | null
          id?: string
          profile_id?: string
          promo_code?: string
          redeemed_at?: string
          redeemer_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "promotion_redemptions_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: false
            referencedRelation: "checkouts"
            referencedColumns: ["id"]
          },
        ]
      }
      regions: {
        Row: {
          amex_enabled: boolean
          balance_max: number
          balance_min: number
          bank_transfer_enabled: boolean
          citizen_id_max: number
          citizen_id_min: number
          created_at: string
          credit_debit_enabled: boolean
          id: string
          name: string
          stripe_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          amex_enabled?: boolean
          balance_max?: number
          balance_min?: number
          bank_transfer_enabled?: boolean
          citizen_id_max?: number
          citizen_id_min?: number
          created_at?: string
          credit_debit_enabled?: boolean
          id?: string
          name: string
          stripe_enabled?: boolean
        }
        Update: {
          amex_enabled?: boolean
          balance_max?: number
          balance_min?: number
          bank_transfer_enabled?: boolean
          citizen_id_max?: number
          citizen_id_min?: number
          created_at?: string
          credit_debit_enabled?: boolean
          id?: string
          name?: string
          stripe_enabled?: boolean
        }
        Relationships: []
      }
      roblox_link_requests: {
        Row: {
          claimed: boolean
          claimed_roblox_user_id: number | null
          claimed_roblox_username: string | null
          code: string
          created_at: string
          expires_at: string
          id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          claimed?: boolean
          claimed_roblox_user_id?: number | null
          claimed_roblox_username?: string | null
          code: string
          created_at?: string
          expires_at?: string
          id?: string
          profile_id: string
        }
        Update: {
          claimed?: boolean
          claimed_roblox_user_id?: number | null
          claimed_roblox_username?: string | null
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          profile_id?: string
        }
        Relationships: []
      }
      sale_notifications: {
        Row: {
          amount: number
          created_at: string
          id: string
          product_name: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          product_name: string
          profile_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          product_name?: string
          profile_id?: string
        }
        Relationships: []
      }
      stock_transactions: {
        Row: {
          created_at: string
          id: string
          price_per_share: number
          profile_id: string
          shares: number
          stock_id: string
          total_amount: number
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          price_per_share: number
          profile_id: string
          shares: number
          stock_id: string
          total_amount: number
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          price_per_share?: number
          profile_id?: string
          shares?: number
          stock_id?: string
          total_amount?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_transactions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_transactions_stock_id_fkey"
            columns: ["stock_id"]
            isOneToOne: false
            referencedRelation: "stocks"
            referencedColumns: ["id"]
          },
        ]
      }
      stocks: {
        Row: {
          company_name: string
          created_at: string
          current_price: number
          description: string | null
          id: string
          is_active: boolean
          logo_url: string | null
          price_range_max: number
          price_range_min: number
          scheduled_at: string | null
          scheduled_price: number | null
          ticker: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_name: string
          created_at?: string
          current_price?: number
          description?: string | null
          id?: string
          is_active?: boolean
          logo_url?: string | null
          price_range_max?: number
          price_range_min?: number
          scheduled_at?: string | null
          scheduled_price?: number | null
          ticker: string
          updated_at?: string
        }
        Update: {
          company_name?: string
          created_at?: string
          current_price?: number
          description?: string | null
          id?: string
          is_active?: boolean
          logo_url?: string | null
          price_range_max?: number
          price_range_min?: number
          scheduled_at?: string | null
          scheduled_price?: number | null
          ticker?: string
          updated_at?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          amount_crs: number | null
          created_at: string
          id: string
          profile_id: string
          recipient_username: string | null
          sender_username: string | null
          source: string
          transaction_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          amount_crs?: number | null
          created_at?: string
          id?: string
          profile_id: string
          recipient_username?: string | null
          sender_username?: string | null
          source?: string
          transaction_id: string
          type: string
        }
        Update: {
          amount?: number
          amount_crs?: number | null
          created_at?: string
          id?: string
          profile_id?: string
          recipient_username?: string | null
          sender_username?: string | null
          source?: string
          transaction_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_stocks: {
        Row: {
          avg_buy_price: number
          created_at: string
          id: string
          profile_id: string
          shares: number
          stock_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avg_buy_price?: number
          created_at?: string
          id?: string
          profile_id: string
          shares?: number
          stock_id: string
          updated_at?: string
        }
        Update: {
          avg_buy_price?: number
          created_at?: string
          id?: string
          profile_id?: string
          shares?: number
          stock_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_stocks_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_stocks_stock_id_fkey"
            columns: ["stock_id"]
            isOneToOne: false
            referencedRelation: "stocks"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_logs: {
        Row: {
          api_payment_id: string
          attempt_number: number
          created_at: string
          error_message: string | null
          id: string
          response_body: string | null
          status_code: number | null
          success: boolean
          webhook_url: string
        }
        ComputedFields: never
        Insert: {
          api_payment_id: string
          attempt_number?: number
          created_at?: string
          error_message?: string | null
          id?: string
          response_body?: string | null
          status_code?: number | null
          success?: boolean
          webhook_url: string
        }
        Update: {
          api_payment_id?: string
          attempt_number?: number
          created_at?: string
          error_message?: string | null
          id?: string
          response_body?: string | null
          status_code?: number | null
          success?: boolean
          webhook_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_logs_api_payment_id_fkey"
            columns: ["api_payment_id"]
            isOneToOne: false
            referencedRelation: "api_payments"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_issue_payout: {
        Args: {
          p_admin_profile_id: string
          p_amount_crs: number
          p_password: string
          p_profile_id: string
          p_reason: string
        }
        Returns: Json
      }
      admin_list_payouts: {
        Args: { p_admin_profile_id: string; p_password: string }
        Returns: {
          admin_profile_id: string
          amount_crs: number
          amount_local: number
          created_at: string
          id: string
          profile_id: string
          reason: string
          refund_transaction_id: string | null
          refunded_at: string | null
          transaction_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "admin_payouts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_refund_payout: {
        Args: {
          p_admin_profile_id: string
          p_password: string
          p_payout_id: string
        }
        Returns: Json
      }
      card_currency_rate: { Args: { club: string }; Returns: number }
      charge_card_atomic: {
        Args: {
          p_amount_crs: number
          p_card_number: string
          p_cvv: string
          p_description: string
          p_merchant_id: string
          p_month: string
          p_reference: string
          p_year: string
        }
        Returns: Json
      }
      credit_snapshot: { Args: { p_profile_id: string }; Returns: Json }
      crs_admin_list_managers: {
        Args: { p_admin_profile_id: string; p_password: string }
        Returns: {
          assigned_at: string
          club_name: string
          profile_id: string
          username: string
        }[]
      }
      crs_currency_manager_access: {
        Args: { p_profile_id: string }
        Returns: boolean
      }
      crs_fund_account: {
        Args: {
          p_amount_crs: number
          p_password: string
          p_profile_id: string
          p_reason: string
          p_recipient_username: string
        }
        Returns: Json
      }
      crs_manager_dashboard: {
        Args: { p_password: string; p_profile_id: string }
        Returns: Json
      }
      crs_print_money: {
        Args: {
          p_amount_crs: number
          p_password: string
          p_profile_id: string
          p_reason: string
        }
        Returns: Json
      }
      crs_set_manager: {
        Args: {
          p_active: boolean
          p_admin_profile_id: string
          p_password: string
          p_target_profile_id: string
        }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      purchase_regional_card: {
        Args: { p_password: string; p_product_id: string; p_profile_id: string }
        Returns: {
          balance: number
          card_number: string
          cardholder_name: string
          cashback_crs: number
          color: string
          created_at: string
          cvv: string
          discounted_crs: number
          expiry_month: string
          expiry_year: string
          id: string
          is_active: boolean
          is_imported: boolean
          last_spent_at: string | null
          nickname: string | null
          payments_count: number
          product_id: string | null
          profile_id: string
          spent_crs: number
          type: string
        }
        SetofOptions: {
          from: "*"
          to: "cards"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      repay_loan: {
        Args: { p_amount_crs: number; p_loan_id: string; p_profile_id: string }
        Returns: Json
      }
      request_loan: {
        Args: { p_amount_crs: number; p_profile_id: string }
        Returns: Json
      }
      update_card_product: {
        Args: {
          p_active: boolean
          p_benefits: string
          p_cashback: number
          p_discount: number
          p_id: string
          p_password: string
          p_profile_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
