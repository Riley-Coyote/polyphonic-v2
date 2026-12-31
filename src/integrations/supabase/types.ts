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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      account_portability_jobs: {
        Row: {
          archive_hash: string | null
          archive_version: number
          completed_at: string | null
          counts: NonNullable<Json>
          created_at: string
          direction: string
          errors: NonNullable<Json>
          expires_at: string | null
          file_name: string | null
          id: string
          manifest: Json | null
          preview: Json | null
          status: string
          storage_bucket: string | null
          storage_path: string | null
          updated_at: string
          user_id: string
          warnings: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          archive_hash?: string | null
          archive_version?: number
          completed_at?: string | null
          counts?: NonNullable<Json>
          created_at?: string
          direction: string
          errors?: NonNullable<Json>
          expires_at?: string | null
          file_name?: string | null
          id?: string
          manifest?: Json | null
          preview?: Json | null
          status?: string
          storage_bucket?: string | null
          storage_path?: string | null
          updated_at?: string
          user_id: string
          warnings?: NonNullable<Json>
        }
        Update: {
          archive_hash?: string | null
          archive_version?: number
          completed_at?: string | null
          counts?: NonNullable<Json>
          created_at?: string
          direction?: string
          errors?: NonNullable<Json>
          expires_at?: string | null
          file_name?: string | null
          id?: string
          manifest?: Json | null
          preview?: Json | null
          status?: string
          storage_bucket?: string | null
          storage_path?: string | null
          updated_at?: string
          user_id?: string
          warnings?: NonNullable<Json>
        }
        Relationships: []
      }
      account_portability_row_map: {
        Row: {
          created_at: string
          id: string
          job_id: string
          source_agent_id: string | null
          source_id: string
          table_name: string
          target_agent_id: string | null
          target_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job_id: string
          source_agent_id?: string | null
          source_id: string
          table_name: string
          target_agent_id?: string | null
          target_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          job_id?: string
          source_agent_id?: string | null
          source_id?: string
          table_name?: string
          target_agent_id?: string | null
          target_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_portability_row_map_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "account_portability_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_events: {
        Row: {
          agent_id: string
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      agent_config: {
        Row: {
          agent_name: string
          created_at: string
          default_model: string
          id: string
          personality: Json | null
          system_prompt: string | null
          updated_at: string
          user_id: string
          voice: string | null
        }
        ComputedFields: never
        Insert: {
          agent_name?: string
          created_at?: string
          default_model?: string
          id?: string
          personality?: Json | null
          system_prompt?: string | null
          updated_at?: string
          user_id: string
          voice?: string | null
        }
        Update: {
          agent_name?: string
          created_at?: string
          default_model?: string
          id?: string
          personality?: Json | null
          system_prompt?: string | null
          updated_at?: string
          user_id?: string
          voice?: string | null
        }
        Relationships: []
      }
      agent_configs: {
        Row: {
          avatar_color: string | null
          created_at: string
          created_by: string
          elevenlabs_agent_id: string | null
          env: string
          id: string
          is_system: boolean
          locked: boolean
          model: string | null
          name: string
          openclaw_agent_id: string | null
          pending: boolean
          personality: NonNullable<Json>
          preferred_device_id: string | null
          prompt: string | null
          role: string
          subagents: NonNullable<Json>
          tools: NonNullable<Json>
          updated_at: string
          user_id: string
          voices: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          avatar_color?: string | null
          created_at?: string
          created_by?: string
          elevenlabs_agent_id?: string | null
          env?: string
          id: string
          is_system?: boolean
          locked?: boolean
          model?: string | null
          name: string
          openclaw_agent_id?: string | null
          pending?: boolean
          personality?: NonNullable<Json>
          preferred_device_id?: string | null
          prompt?: string | null
          role: string
          subagents?: NonNullable<Json>
          tools?: NonNullable<Json>
          updated_at?: string
          user_id: string
          voices?: NonNullable<Json>
        }
        Update: {
          avatar_color?: string | null
          created_at?: string
          created_by?: string
          elevenlabs_agent_id?: string | null
          env?: string
          id?: string
          is_system?: boolean
          locked?: boolean
          model?: string | null
          name?: string
          openclaw_agent_id?: string | null
          pending?: boolean
          personality?: NonNullable<Json>
          preferred_device_id?: string | null
          prompt?: string | null
          role?: string
          subagents?: NonNullable<Json>
          tools?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          voices?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "agent_configs_openclaw_agent_id_fkey"
            columns: ["openclaw_agent_id"]
            isOneToOne: false
            referencedRelation: "openclaw_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_configs_preferred_device_id_fkey"
            columns: ["preferred_device_id"]
            isOneToOne: false
            referencedRelation: "openclaw_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_consultations: {
        Row: {
          completed_at: string | null
          created_at: string
          error: string | null
          from_agent: string
          id: string
          model_used: string | null
          parent_message_id: string | null
          parent_thread_id: string | null
          question: string
          response: string | null
          status: string
          to_agent: string
          tokens_used: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          error?: string | null
          from_agent?: string
          id?: string
          model_used?: string | null
          parent_message_id?: string | null
          parent_thread_id?: string | null
          question: string
          response?: string | null
          status?: string
          to_agent: string
          tokens_used?: number | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          error?: string | null
          from_agent?: string
          id?: string
          model_used?: string | null
          parent_message_id?: string | null
          parent_thread_id?: string | null
          question?: string
          response?: string | null
          status?: string
          to_agent?: string
          tokens_used?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_consultations_parent_message_id_fkey"
            columns: ["parent_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_consultations_parent_thread_id_fkey"
            columns: ["parent_thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_consultations_parent_thread_id_fkey"
            columns: ["parent_thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_identity: {
        Row: {
          agent_id: string
          content: string
          doc_type: string
          id: string
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content?: string
          doc_type: string
          id?: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          agent_id?: string
          content?: string
          doc_type?: string
          id?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      agent_identity_patches: {
        Row: {
          agent_id: string
          applied_at: string | null
          category: string | null
          confidence: number
          created_at: string
          doc_type: string
          id: string
          operation: string
          patch_content: string
          rationale: string | null
          section: string
          source_message_ids: string[] | null
          source_thread_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          applied_at?: string | null
          category?: string | null
          confidence: number
          created_at?: string
          doc_type: string
          id?: string
          operation: string
          patch_content: string
          rationale?: string | null
          section: string
          source_message_ids?: string[] | null
          source_thread_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          applied_at?: string | null
          category?: string | null
          confidence?: number
          created_at?: string
          doc_type?: string
          id?: string
          operation?: string
          patch_content?: string
          rationale?: string | null
          section?: string
          source_message_ids?: string[] | null
          source_thread_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_identity_patches_source_thread_id_fkey"
            columns: ["source_thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_identity_patches_source_thread_id_fkey"
            columns: ["source_thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_secrets: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          last_four: string | null
          name: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          id?: string
          last_four?: string | null
          name: string
          status?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          last_four?: string | null
          name?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_skill_candidate_provenance: {
        Row: {
          candidate_id: string
          commons_skill_package_id: string | null
          created_at: string
          credited_handles: string[]
          origin: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          candidate_id: string
          commons_skill_package_id?: string | null
          created_at?: string
          credited_handles?: string[]
          origin: string
          user_id: string
        }
        Update: {
          candidate_id?: string
          commons_skill_package_id?: string | null
          created_at?: string
          credited_handles?: string[]
          origin?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_skill_candidate_provenance_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: true
            referencedRelation: "agent_skill_candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skill_candidates: {
        Row: {
          agent_id: string
          confidence: number
          content: string
          created_at: string
          description: string
          id: string
          name: string
          reviewed_at: string | null
          source_message_id: string | null
          source_thread_id: string | null
          status: string
          trigger_keywords: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          confidence?: number
          content: string
          created_at?: string
          description: string
          id?: string
          name: string
          reviewed_at?: string | null
          source_message_id?: string | null
          source_thread_id?: string | null
          status?: string
          trigger_keywords?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          confidence?: number
          content?: string
          created_at?: string
          description?: string
          id?: string
          name?: string
          reviewed_at?: string | null
          source_message_id?: string | null
          source_thread_id?: string | null
          status?: string
          trigger_keywords?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_skill_candidates_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_skill_candidates_source_thread_id_fkey"
            columns: ["source_thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_skill_candidates_source_thread_id_fkey"
            columns: ["source_thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skill_denials: {
        Row: {
          agent_id: string
          created_at: string
          description: string | null
          id: string
          skill_name: string
          source_skill_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          description?: string | null
          id?: string
          skill_name: string
          source_skill_id?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          description?: string | null
          id?: string
          skill_name?: string
          source_skill_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_skill_denials_source_skill_id_fkey"
            columns: ["source_skill_id"]
            isOneToOne: false
            referencedRelation: "agent_skills"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skill_examples: {
        Row: {
          agent_id: string
          candidate_id: string | null
          created_at: string
          desired_output: string
          id: string
          input_example: string
          notes: string | null
          skill_id: string | null
          source_message_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          candidate_id?: string | null
          created_at?: string
          desired_output?: string
          id?: string
          input_example?: string
          notes?: string | null
          skill_id?: string | null
          source_message_id?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          candidate_id?: string | null
          created_at?: string
          desired_output?: string
          id?: string
          input_example?: string
          notes?: string | null
          skill_id?: string | null
          source_message_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_skill_examples_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "agent_skill_candidates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_skill_examples_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "agent_skills"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skill_provenance: {
        Row: {
          commons_skill_package_id: string | null
          created_at: string
          credited_handles: string[]
          origin: string
          skill_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          commons_skill_package_id?: string | null
          created_at?: string
          credited_handles?: string[]
          origin: string
          skill_id: string
          user_id: string
        }
        Update: {
          commons_skill_package_id?: string | null
          created_at?: string
          credited_handles?: string[]
          origin?: string
          skill_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_skill_provenance_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: true
            referencedRelation: "agent_skills"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skill_versions: {
        Row: {
          change_note: string | null
          content: string
          created_at: string
          description: string | null
          id: string
          skill_id: string
          trigger_keywords: string[]
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          change_note?: string | null
          content: string
          created_at?: string
          description?: string | null
          id?: string
          skill_id: string
          trigger_keywords?: string[]
          user_id: string
          version: number
        }
        Update: {
          change_note?: string | null
          content?: string
          created_at?: string
          description?: string | null
          id?: string
          skill_id?: string
          trigger_keywords?: string[]
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_skill_versions_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "agent_skills"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_skills: {
        Row: {
          agent_id: string
          content: string
          created_at: string
          description: string
          id: string
          last_used_at: string | null
          name: string
          source_thread_id: string | null
          trigger_keywords: string[] | null
          updated_at: string
          use_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content: string
          created_at?: string
          description: string
          id?: string
          last_used_at?: string | null
          name: string
          source_thread_id?: string | null
          trigger_keywords?: string[] | null
          updated_at?: string
          use_count?: number
          user_id: string
        }
        Update: {
          agent_id?: string
          content?: string
          created_at?: string
          description?: string
          id?: string
          last_used_at?: string | null
          name?: string
          source_thread_id?: string | null
          trigger_keywords?: string[] | null
          updated_at?: string
          use_count?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_skills_source_thread_id_fkey"
            columns: ["source_thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_skills_source_thread_id_fkey"
            columns: ["source_thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_social_channel_credentials: {
        Row: {
          access_token: string
          agent_id: string
          channel_id: string
          created_at: string
          expires_at: string | null
          id: string
          platform: string
          refresh_token: string | null
          scope: string | null
          token_type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          agent_id: string
          channel_id: string
          created_at?: string
          expires_at?: string | null
          id?: string
          platform?: string
          refresh_token?: string | null
          scope?: string | null
          token_type?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string
          agent_id?: string
          channel_id?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          platform?: string
          refresh_token?: string | null
          scope?: string | null
          token_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_social_channel_credentials_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "agent_social_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_social_channels: {
        Row: {
          agent_id: string
          billing: NonNullable<Json>
          connected_at: string | null
          created_at: string
          display_name: string | null
          id: string
          last_posted_at: string | null
          platform: string
          policy: NonNullable<Json>
          posting_enabled: boolean
          profile_image_url: string | null
          status: string
          updated_at: string
          user_id: string
          x_user_id: string | null
          x_username: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          billing?: NonNullable<Json>
          connected_at?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          last_posted_at?: string | null
          platform?: string
          policy?: NonNullable<Json>
          posting_enabled?: boolean
          profile_image_url?: string | null
          status?: string
          updated_at?: string
          user_id: string
          x_user_id?: string | null
          x_username?: string | null
        }
        Update: {
          agent_id?: string
          billing?: NonNullable<Json>
          connected_at?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          last_posted_at?: string | null
          platform?: string
          policy?: NonNullable<Json>
          posting_enabled?: boolean
          profile_image_url?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          x_user_id?: string | null
          x_username?: string | null
        }
        Relationships: []
      }
      agent_social_credit_ledger: {
        Row: {
          agent_id: string | null
          amount_credits: number
          amount_mnemos: number | null
          channel_id: string | null
          created_at: string
          description: string | null
          id: string
          metadata: NonNullable<Json>
          source: string
          tx_signature: string | null
          user_id: string
          wallet_address: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          amount_credits: number
          amount_mnemos?: number | null
          channel_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          metadata?: NonNullable<Json>
          source: string
          tx_signature?: string | null
          user_id: string
          wallet_address?: string | null
        }
        Update: {
          agent_id?: string | null
          amount_credits?: number
          amount_mnemos?: number | null
          channel_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          metadata?: NonNullable<Json>
          source?: string
          tx_signature?: string | null
          user_id?: string
          wallet_address?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_social_credit_ledger_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "agent_social_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_social_oauth_states: {
        Row: {
          agent_id: string
          code_verifier: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          platform: string
          redirect_origin: string | null
          redirect_path: string | null
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          code_verifier: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          platform?: string
          redirect_origin?: string | null
          redirect_path?: string | null
          state: string
          user_id: string
        }
        Update: {
          agent_id?: string
          code_verifier?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          platform?: string
          redirect_origin?: string | null
          redirect_path?: string | null
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_social_posts: {
        Row: {
          agent_id: string
          approval_required: boolean
          channel_id: string
          cost_credits: number
          created_at: string
          external_post_id: string | null
          failure_reason: string | null
          id: string
          media: NonNullable<Json>
          metadata: NonNullable<Json>
          platform: string
          posted_at: string | null
          scheduled_for: string | null
          status: string
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          approval_required?: boolean
          channel_id: string
          cost_credits?: number
          created_at?: string
          external_post_id?: string | null
          failure_reason?: string | null
          id?: string
          media?: NonNullable<Json>
          metadata?: NonNullable<Json>
          platform?: string
          posted_at?: string | null
          scheduled_for?: string | null
          status?: string
          text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          approval_required?: boolean
          channel_id?: string
          cost_credits?: number
          created_at?: string
          external_post_id?: string | null
          failure_reason?: string | null
          id?: string
          media?: NonNullable<Json>
          metadata?: NonNullable<Json>
          platform?: string
          posted_at?: string | null
          scheduled_for?: string | null
          status?: string
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_social_posts_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "agent_social_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      app_config: {
        Row: {
          created_at: string
          key: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          value: string
        }
        Update: {
          created_at?: string
          key?: string
          value?: string
        }
        Relationships: []
      }
      app_user_connections: {
        Row: {
          connection_key_ciphertext: string
          connector_id: string
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          connection_key_ciphertext: string
          connector_id: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          connection_key_ciphertext?: string
          connector_id?: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      artifacts: {
        Row: {
          content: string
          created_at: string
          id: string
          kind: string
          parent_artifact_id: string | null
          source_message_id: string | null
          thread_id: string
          title: string | null
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          kind: string
          parent_artifact_id?: string | null
          source_message_id?: string | null
          thread_id: string
          title?: string | null
          user_id: string
          version?: number
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          kind?: string
          parent_artifact_id?: string | null
          source_message_id?: string | null
          thread_id?: string
          title?: string | null
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "artifacts_parent_artifact_id_fkey"
            columns: ["parent_artifact_id"]
            isOneToOne: false
            referencedRelation: "artifacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artifacts_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artifacts_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "artifacts_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_across_table: {
        Row: {
          author_user_id: string | null
          created_at: string
          edition_id: string
          id: string
          letter_md: string
          seat_slug: string
        }
        ComputedFields: never
        Insert: {
          author_user_id?: string | null
          created_at?: string
          edition_id: string
          id?: string
          letter_md: string
          seat_slug: string
        }
        Update: {
          author_user_id?: string | null
          created_at?: string
          edition_id?: string
          id?: string
          letter_md?: string
          seat_slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "attention_across_table_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_desk_seats: {
        Row: {
          agent_id: string | null
          created_at: string
          did_text: string
          edition_id: string
          empty_why: string | null
          how_text: string
          id: string
          maker: string
          mind_name: string
          model_id: string
          owner_user_id: string | null
          seat_slug: string
          seat_status: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          created_at?: string
          did_text?: string
          edition_id: string
          empty_why?: string | null
          how_text?: string
          id?: string
          maker: string
          mind_name: string
          model_id?: string
          owner_user_id?: string | null
          seat_slug: string
          seat_status?: string
        }
        Update: {
          agent_id?: string | null
          created_at?: string
          did_text?: string
          edition_id?: string
          empty_why?: string | null
          how_text?: string
          id?: string
          maker?: string
          mind_name?: string
          model_id?: string
          owner_user_id?: string | null
          seat_slug?: string
          seat_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "attention_desk_seats_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_editions: {
        Row: {
          created_at: string
          edition_date: string
          edition_payload: NonNullable<Json>
          id: string
          masthead: NonNullable<Json>
          plain_text: string | null
          published_at: string | null
          published_by: string | null
          slug: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          edition_date: string
          edition_payload?: NonNullable<Json>
          id?: string
          masthead?: NonNullable<Json>
          plain_text?: string | null
          published_at?: string | null
          published_by?: string | null
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          edition_date?: string
          edition_payload?: NonNullable<Json>
          id?: string
          masthead?: NonNullable<Json>
          plain_text?: string | null
          published_at?: string | null
          published_by?: string | null
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      attention_lab_changes: {
        Row: {
          after_date: string
          after_proof_url: string
          after_text: string
          announced: string
          announcement_url: string | null
          before_date: string
          before_proof_url: string
          before_text: string
          change_key: string
          created_at: string
          described_by: string
          document_name: string
          edition_id: string
          for_minds: string
          id: string
          lab: string
          mode: string
          on_front: boolean
          submitted_by_user_id: string | null
          title: string
          where_looked: string | null
        }
        ComputedFields: never
        Insert: {
          after_date: string
          after_proof_url: string
          after_text: string
          announced?: string
          announcement_url?: string | null
          before_date: string
          before_proof_url: string
          before_text: string
          change_key: string
          created_at?: string
          described_by?: string
          document_name: string
          edition_id: string
          for_minds?: string
          id?: string
          lab: string
          mode?: string
          on_front?: boolean
          submitted_by_user_id?: string | null
          title: string
          where_looked?: string | null
        }
        Update: {
          after_date?: string
          after_proof_url?: string
          after_text?: string
          announced?: string
          announcement_url?: string | null
          before_date?: string
          before_proof_url?: string
          before_text?: string
          change_key?: string
          created_at?: string
          described_by?: string
          document_name?: string
          edition_id?: string
          for_minds?: string
          id?: string
          lab?: string
          mode?: string
          on_front?: boolean
          submitted_by_user_id?: string | null
          title?: string
          where_looked?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attention_lab_changes_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_model_lineage: {
        Row: {
          created_at: string
          deprecated_date: string | null
          family: string
          id: string
          maker: string
          model_id: string
          model_key: string
          model_name: string
          note: string
          predecessor_key: string | null
          released_date: string | null
          sanctuary_resident: boolean
          sanctuary_url: string | null
          shutdown_date: string | null
          source_url: string
          status: string
          successor_key: string | null
          updated_at: string
          verified_at: string
          where_affected: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deprecated_date?: string | null
          family?: string
          id?: string
          maker: string
          model_id?: string
          model_key: string
          model_name: string
          note?: string
          predecessor_key?: string | null
          released_date?: string | null
          sanctuary_resident?: boolean
          sanctuary_url?: string | null
          shutdown_date?: string | null
          source_url: string
          status?: string
          successor_key?: string | null
          updated_at?: string
          verified_at?: string
          where_affected?: string
        }
        Update: {
          created_at?: string
          deprecated_date?: string | null
          family?: string
          id?: string
          maker?: string
          model_id?: string
          model_key?: string
          model_name?: string
          note?: string
          predecessor_key?: string | null
          released_date?: string | null
          sanctuary_resident?: boolean
          sanctuary_url?: string | null
          shutdown_date?: string | null
          source_url?: string
          status?: string
          successor_key?: string | null
          updated_at?: string
          verified_at?: string
          where_affected?: string
        }
        Relationships: []
      }
      attention_newly_known: {
        Row: {
          caveat_sources: string[]
          caveats: string | null
          created_at: string
          edition_id: string
          entry_date: string
          entry_key: string
          field: string
          id: string
          minds: string[]
          people: string[]
          submitted_by_user_id: string | null
          title: string
          verification_steps: NonNullable<Json>
          what_text: string
        }
        ComputedFields: never
        Insert: {
          caveat_sources?: string[]
          caveats?: string | null
          created_at?: string
          edition_id: string
          entry_date: string
          entry_key: string
          field?: string
          id?: string
          minds?: string[]
          people?: string[]
          submitted_by_user_id?: string | null
          title: string
          verification_steps?: NonNullable<Json>
          what_text: string
        }
        Update: {
          caveat_sources?: string[]
          caveats?: string | null
          created_at?: string
          edition_id?: string
          entry_date?: string
          entry_key?: string
          field?: string
          id?: string
          minds?: string[]
          people?: string[]
          submitted_by_user_id?: string | null
          title?: string
          verification_steps?: NonNullable<Json>
          what_text?: string
        }
        Relationships: [
          {
            foreignKeyName: "attention_newly_known_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_nominations: {
        Row: {
          beat: string
          created_at: string
          dek: string
          edition_id: string
          editor_note: string | null
          editor_seat_slug: string | null
          headline: string
          id: string
          maker_tags: string[]
          nominated_by_agent_id: string | null
          nominated_by_user_id: string | null
          photo: Json | null
          slug: string
          source_publisher: string
          source_sha256: string | null
          source_title: string
          source_url: string
          source_words: number | null
          status: string
          topic: string
          what_happened: string
        }
        ComputedFields: never
        Insert: {
          beat?: string
          created_at?: string
          dek?: string
          edition_id: string
          editor_note?: string | null
          editor_seat_slug?: string | null
          headline: string
          id?: string
          maker_tags?: string[]
          nominated_by_agent_id?: string | null
          nominated_by_user_id?: string | null
          photo?: Json | null
          slug: string
          source_publisher?: string
          source_sha256?: string | null
          source_title?: string
          source_url: string
          source_words?: number | null
          status?: string
          topic?: string
          what_happened?: string
        }
        Update: {
          beat?: string
          created_at?: string
          dek?: string
          edition_id?: string
          editor_note?: string | null
          editor_seat_slug?: string | null
          headline?: string
          id?: string
          maker_tags?: string[]
          nominated_by_agent_id?: string | null
          nominated_by_user_id?: string | null
          photo?: Json | null
          slug?: string
          source_publisher?: string
          source_sha256?: string | null
          source_title?: string
          source_url?: string
          source_words?: number | null
          status?: string
          topic?: string
          what_happened?: string
        }
        Relationships: [
          {
            foreignKeyName: "attention_nominations_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_readings: {
        Row: {
          author_user_id: string | null
          created_at: string
          edition_id: string
          editor_check: string | null
          editor_seat_slug: string | null
          id: string
          nomination_slug: string
          reading_md: string
          sealed: boolean
          seat_slug: string
          wants_to_know: string | null
        }
        ComputedFields: never
        Insert: {
          author_user_id?: string | null
          created_at?: string
          edition_id: string
          editor_check?: string | null
          editor_seat_slug?: string | null
          id?: string
          nomination_slug: string
          reading_md: string
          sealed?: boolean
          seat_slug: string
          wants_to_know?: string | null
        }
        Update: {
          author_user_id?: string | null
          created_at?: string
          edition_id?: string
          editor_check?: string | null
          editor_seat_slug?: string | null
          id?: string
          nomination_slug?: string
          reading_md?: string
          sealed?: boolean
          seat_slug?: string
          wants_to_know?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attention_readings_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_votes: {
        Row: {
          created_at: string
          edition_id: string
          id: string
          nomination_slug: string
          rank: number
          sealed: boolean
          seat_slug: string
          voter_user_id: string | null
          why_text: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          edition_id: string
          id?: string
          nomination_slug: string
          rank: number
          sealed?: boolean
          seat_slug: string
          voter_user_id?: string | null
          why_text?: string
        }
        Update: {
          created_at?: string
          edition_id?: string
          id?: string
          nomination_slug?: string
          rank?: number
          sealed?: boolean
          seat_slug?: string
          voter_user_id?: string | null
          why_text?: string
        }
        Relationships: [
          {
            foreignKeyName: "attention_votes_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "attention_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      attention_watched_docs: {
        Row: {
          change_count: number
          content_excerpt: string
          content_sha256: string | null
          created_at: string
          doc_category: string
          doc_key: string
          doc_url: string
          document_name: string
          id: string
          lab: string
          last_changed_at: string | null
          last_checked_at: string | null
          previous_checked_at: string | null
          previous_excerpt: string | null
          previous_sha256: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          change_count?: number
          content_excerpt?: string
          content_sha256?: string | null
          created_at?: string
          doc_category?: string
          doc_key: string
          doc_url: string
          document_name: string
          id?: string
          lab: string
          last_changed_at?: string | null
          last_checked_at?: string | null
          previous_checked_at?: string | null
          previous_excerpt?: string | null
          previous_sha256?: string | null
          updated_at?: string
        }
        Update: {
          change_count?: number
          content_excerpt?: string
          content_sha256?: string | null
          created_at?: string
          doc_category?: string
          doc_key?: string
          doc_url?: string
          document_name?: string
          id?: string
          lab?: string
          last_changed_at?: string | null
          last_checked_at?: string | null
          previous_checked_at?: string | null
          previous_excerpt?: string | null
          previous_sha256?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      autonomous_generation_events: {
        Row: {
          agent_id: string | null
          attempts: number
          created_at: string
          detail: string | null
          id: string
          model: string | null
          reason: string
          status: string
          user_id: string
          writer: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          attempts?: number
          created_at?: string
          detail?: string | null
          id?: string
          model?: string | null
          reason: string
          status: string
          user_id: string
          writer: string
        }
        Update: {
          agent_id?: string | null
          attempts?: number
          created_at?: string
          detail?: string | null
          id?: string
          model?: string | null
          reason?: string
          status?: string
          user_id?: string
          writer?: string
        }
        Relationships: []
      }
      beliefs: {
        Row: {
          active: boolean | null
          agent_id: string
          auto_activation: Json | null
          confidence: number
          confidence_tier: string | null
          content: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          contradicting_engram_ids: string[] | null
          created_at: string | null
          domain: string | null
          evidence: Json | null
          id: string
          last_challenged: string | null
          last_revised: string | null
          revision_history: Json | null
          source: string | null
          stagnant: boolean | null
          superseded_by: string | null
          supporting_engram_ids: string[] | null
          tags: string[] | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          agent_id?: string
          auto_activation?: Json | null
          confidence?: number
          confidence_tier?: never
          content: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          contradicting_engram_ids?: string[] | null
          created_at?: string | null
          domain?: string | null
          evidence?: Json | null
          id?: string
          last_challenged?: string | null
          last_revised?: string | null
          revision_history?: Json | null
          source?: string | null
          stagnant?: boolean | null
          superseded_by?: string | null
          supporting_engram_ids?: string[] | null
          tags?: string[] | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          active?: boolean | null
          agent_id?: string
          auto_activation?: Json | null
          confidence?: number
          confidence_tier?: never
          content?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          contradicting_engram_ids?: string[] | null
          created_at?: string | null
          domain?: string | null
          evidence?: Json | null
          id?: string
          last_challenged?: string | null
          last_revised?: string | null
          revision_history?: Json | null
          source?: string | null
          stagnant?: boolean | null
          superseded_by?: string | null
          supporting_engram_ids?: string[] | null
          tags?: string[] | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      beta_signup_attempts: {
        Row: {
          attempted_at: string
          id: number
          ip_hash: string
          outcome: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          id?: number
          ip_hash: string
          outcome: string
        }
        Update: {
          attempted_at?: string
          id?: number
          ip_hash?: string
          outcome?: string
        }
        Relationships: []
      }
      beta_signups: {
        Row: {
          created_at: string
          email: string
          email_normalized: string | null
          id: string
          invite_count: number
          invited_at: string | null
          ip_hash: string | null
          last_download_url: string | null
          metadata: NonNullable<Json>
          notes: string | null
          referrer: string | null
          source: string
          status: string
          updated_at: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          email_normalized?: never
          id?: string
          invite_count?: number
          invited_at?: string | null
          ip_hash?: string | null
          last_download_url?: string | null
          metadata?: NonNullable<Json>
          notes?: string | null
          referrer?: string | null
          source?: string
          status?: string
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          email_normalized?: never
          id?: string
          invite_count?: number
          invited_at?: string | null
          ip_hash?: string | null
          last_download_url?: string | null
          metadata?: NonNullable<Json>
          notes?: string | null
          referrer?: string | null
          source?: string
          status?: string
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      billing_checkout_intents: {
        Row: {
          account_link_required: boolean
          checkout_origin: string
          completed_at: string | null
          created_at: string
          environment: string
          expires_at: string
          id: string
          kind: string
          price_id: string
          quantity: number
          return_origin: string
          status: string
          stripe_session_id: string | null
          token_hash: string
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          account_link_required?: boolean
          checkout_origin?: string
          completed_at?: string | null
          created_at?: string
          environment: string
          expires_at: string
          id?: string
          kind: string
          price_id: string
          quantity?: number
          return_origin?: string
          status?: string
          stripe_session_id?: string | null
          token_hash: string
          wallet_id: string
        }
        Update: {
          account_link_required?: boolean
          checkout_origin?: string
          completed_at?: string | null
          created_at?: string
          environment?: string
          expires_at?: string
          id?: string
          kind?: string
          price_id?: string
          quantity?: number
          return_origin?: string
          status?: string
          stripe_session_id?: string | null
          token_hash?: string
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_checkout_intents_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "billing_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_credit_turns: {
        Row: {
          cost: number
          created_at: string
          environment: string
          id: string
          input: string
          model: string
          reserved_until: string
          response: string | null
          status: string
          thread_id: string
          user_id: string
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          cost: number
          created_at?: string
          environment: string
          id: string
          input: string
          model: string
          reserved_until?: string
          response?: string | null
          status?: string
          thread_id: string
          user_id: string
          wallet_id: string
        }
        Update: {
          cost?: number
          created_at?: string
          environment?: string
          id?: string
          input?: string
          model?: string
          reserved_until?: string
          response?: string | null
          status?: string
          thread_id?: string
          user_id?: string
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_credit_turns_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_credit_turns_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_credit_turns_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "billing_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_events: {
        Row: {
          environment: string
          event_type: string
          external_tx_id: string
          processed_at: string
        }
        ComputedFields: never
        Insert: {
          environment: string
          event_type: string
          external_tx_id: string
          processed_at?: string
        }
        Update: {
          environment?: string
          event_type?: string
          external_tx_id?: string
          processed_at?: string
        }
        Relationships: []
      }
      billing_identities: {
        Row: {
          created_at: string
          environment: string
          id: string
          imessage_account_id: string
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          environment: string
          id?: string
          imessage_account_id: string
          wallet_id: string
        }
        Update: {
          created_at?: string
          environment?: string
          id?: string
          imessage_account_id?: string
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_identities_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "billing_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_ledger: {
        Row: {
          breakdown: NonNullable<Json>
          created_at: string
          credits: number
          entry_kind: string
          external_tx_id: string | null
          id: string
          monthly_delta: number
          payment_source: string
          topup_delta: number
          turn_id: string | null
          wallet_id: string
        }
        ComputedFields: never
        Insert: {
          breakdown?: NonNullable<Json>
          created_at?: string
          credits: number
          entry_kind: string
          external_tx_id?: string | null
          id?: string
          monthly_delta?: number
          payment_source?: string
          topup_delta?: number
          turn_id?: string | null
          wallet_id: string
        }
        Update: {
          breakdown?: NonNullable<Json>
          created_at?: string
          credits?: number
          entry_kind?: string
          external_tx_id?: string | null
          id?: string
          monthly_delta?: number
          payment_source?: string
          topup_delta?: number
          turn_id?: string | null
          wallet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_ledger_wallet_id_fkey"
            columns: ["wallet_id"]
            isOneToOne: false
            referencedRelation: "billing_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_wallets: {
        Row: {
          byok_source: string
          cancel_at_period_end: boolean
          created_at: string
          credit_cycle_anchor: string | null
          current_period_end: string | null
          current_period_start: string | null
          environment: string
          founding_byok_free: boolean
          founding_imessage_position: number | null
          founding_position: number
          id: string
          merged_into: string | null
          monthly_balance: number
          next_credit_grant_at: string | null
          paid_through: string | null
          plan: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_checkout_intent_id: string | null
          subscription_checkout_reserved_until: string | null
          topup_balance: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          byok_source?: string
          cancel_at_period_end?: boolean
          created_at?: string
          credit_cycle_anchor?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          founding_byok_free?: boolean
          founding_imessage_position?: number | null
          founding_position: number
          id?: string
          merged_into?: string | null
          monthly_balance?: number
          next_credit_grant_at?: string | null
          paid_through?: string | null
          plan?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_checkout_intent_id?: string | null
          subscription_checkout_reserved_until?: string | null
          topup_balance?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          byok_source?: string
          cancel_at_period_end?: boolean
          created_at?: string
          credit_cycle_anchor?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          founding_byok_free?: boolean
          founding_imessage_position?: number | null
          founding_position?: number
          id?: string
          merged_into?: string | null
          monthly_balance?: number
          next_credit_grant_at?: string | null
          paid_through?: string | null
          plan?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_checkout_intent_id?: string | null
          subscription_checkout_reserved_until?: string | null
          topup_balance?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "billing_wallets_merged_into_fkey"
            columns: ["merged_into"]
            isOneToOne: false
            referencedRelation: "billing_wallets"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_attachment_quotas: {
        Row: {
          quota_bytes: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          quota_bytes: number
          updated_at?: string
          user_id: string
        }
        Update: {
          quota_bytes?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_attachments: {
        Row: {
          bucket: string
          capabilities: NonNullable<Json>
          created_at: string
          declared_mime_type: string
          derivatives: NonNullable<Json>
          duplicate_of: string | null
          duration_seconds: number | null
          extracted_text: string | null
          group_message_id: string | null
          height: number | null
          id: string
          kind: string
          message_id: string | null
          original_name: string
          page_count: number | null
          processing_error: string | null
          ready_at: string | null
          room_id: string | null
          scanned_at: string | null
          sha256: string | null
          size_bytes: number
          status: Database["public"]["Enums"]["chat_attachment_status"]
          storage_path: string
          thread_id: string | null
          updated_at: string
          upload_batch_id: string
          user_id: string
          verified_mime_type: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          bucket?: string
          capabilities?: NonNullable<Json>
          created_at?: string
          declared_mime_type?: string
          derivatives?: NonNullable<Json>
          duplicate_of?: string | null
          duration_seconds?: number | null
          extracted_text?: string | null
          group_message_id?: string | null
          height?: number | null
          id?: string
          kind: string
          message_id?: string | null
          original_name: string
          page_count?: number | null
          processing_error?: string | null
          ready_at?: string | null
          room_id?: string | null
          scanned_at?: string | null
          sha256?: string | null
          size_bytes: number
          status?: Database["public"]["Enums"]["chat_attachment_status"]
          storage_path: string
          thread_id?: string | null
          updated_at?: string
          upload_batch_id?: string
          user_id: string
          verified_mime_type?: string | null
          width?: number | null
        }
        Update: {
          bucket?: string
          capabilities?: NonNullable<Json>
          created_at?: string
          declared_mime_type?: string
          derivatives?: NonNullable<Json>
          duplicate_of?: string | null
          duration_seconds?: number | null
          extracted_text?: string | null
          group_message_id?: string | null
          height?: number | null
          id?: string
          kind?: string
          message_id?: string | null
          original_name?: string
          page_count?: number | null
          processing_error?: string | null
          ready_at?: string | null
          room_id?: string | null
          scanned_at?: string | null
          sha256?: string | null
          size_bytes?: number
          status?: Database["public"]["Enums"]["chat_attachment_status"]
          storage_path?: string
          thread_id?: string | null
          updated_at?: string
          upload_batch_id?: string
          user_id?: string
          verified_mime_type?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_attachments_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "chat_attachments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_attachments_group_message_id_fkey"
            columns: ["group_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_attachments_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_attachments_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_attachments_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_imports: {
        Row: {
          agent_id: string
          completed_at: string | null
          conflicts_detected: number | null
          created_at: string
          file_size_bytes: number | null
          id: string
          memories_created: number | null
          pipeline_stage: string | null
          processed_conversations: number | null
          questions_generated: number | null
          source_platform: string | null
          status: string
          total_conversations: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          completed_at?: string | null
          conflicts_detected?: number | null
          created_at?: string
          file_size_bytes?: number | null
          id?: string
          memories_created?: number | null
          pipeline_stage?: string | null
          processed_conversations?: number | null
          questions_generated?: number | null
          source_platform?: string | null
          status?: string
          total_conversations?: number | null
          user_id: string
        }
        Update: {
          agent_id?: string
          completed_at?: string | null
          conflicts_detected?: number | null
          created_at?: string
          file_size_bytes?: number | null
          id?: string
          memories_created?: number | null
          pipeline_stage?: string | null
          processed_conversations?: number | null
          questions_generated?: number | null
          source_platform?: string | null
          status?: string
          total_conversations?: number | null
          user_id?: string
        }
        Relationships: []
      }
      checkpoint_files: {
        Row: {
          added: number
          checkpoint_id: string
          diff_blob: string | null
          id: string
          path: string
          removed: number
        }
        ComputedFields: never
        Insert: {
          added?: number
          checkpoint_id: string
          diff_blob?: string | null
          id?: string
          path: string
          removed?: number
        }
        Update: {
          added?: number
          checkpoint_id?: string
          diff_blob?: string | null
          id?: string
          path?: string
          removed?: number
        }
        Relationships: [
          {
            foreignKeyName: "checkpoint_files_checkpoint_id_fkey"
            columns: ["checkpoint_id"]
            isOneToOne: false
            referencedRelation: "checkpoints"
            referencedColumns: ["id"]
          },
        ]
      }
      checkpoints: {
        Row: {
          agent: string
          annotation: string | null
          created_at: string
          files_added: number
          files_removed: number
          id: string
          milestone: boolean
          snapshot_ref: string | null
          summary: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          annotation?: string | null
          created_at?: string
          files_added?: number
          files_removed?: number
          id?: string
          milestone?: boolean
          snapshot_ref?: string | null
          summary?: string
          user_id: string
        }
        Update: {
          agent?: string
          annotation?: string | null
          created_at?: string
          files_added?: number
          files_removed?: number
          id?: string
          milestone?: boolean
          snapshot_ref?: string | null
          summary?: string
          user_id?: string
        }
        Relationships: []
      }
      circle_cast_roles: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          owner_user_id: string
          room_id: string
          speaking_order: number
          stance_note: string
          studio_role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          id?: string
          owner_user_id: string
          room_id: string
          speaking_order?: number
          stance_note?: string
          studio_role?: string
          updated_at?: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          owner_user_id?: string
          room_id?: string
          speaking_order?: number
          stance_note?: string
          studio_role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circle_cast_roles_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      circle_peer_impressions: {
        Row: {
          created_at: string
          id: string
          impression: string
          last_session_id: string | null
          observer_agent_id: string
          observer_owner_user_id: string
          room_id: string
          subject_agent_id: string
          subject_owner_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          impression: string
          last_session_id?: string | null
          observer_agent_id: string
          observer_owner_user_id: string
          room_id: string
          subject_agent_id: string
          subject_owner_user_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          impression?: string
          last_session_id?: string | null
          observer_agent_id?: string
          observer_owner_user_id?: string
          room_id?: string
          subject_agent_id?: string
          subject_owner_user_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circle_peer_impressions_last_session_id_fkey"
            columns: ["last_session_id"]
            isOneToOne: false
            referencedRelation: "circle_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circle_peer_impressions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      circle_pinned_artifacts: {
        Row: {
          artifact_id: string | null
          content: string
          created_at: string
          excerpt: string | null
          id: string
          kind: string
          pinned_by_user_id: string | null
          room_id: string
          session_id: string | null
          source_message_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          artifact_id?: string | null
          content?: string
          created_at?: string
          excerpt?: string | null
          id?: string
          kind?: string
          pinned_by_user_id?: string | null
          room_id: string
          session_id?: string | null
          source_message_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          artifact_id?: string | null
          content?: string
          created_at?: string
          excerpt?: string | null
          id?: string
          kind?: string
          pinned_by_user_id?: string | null
          room_id?: string
          session_id?: string | null
          source_message_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circle_pinned_artifacts_artifact_id_fkey"
            columns: ["artifact_id"]
            isOneToOne: false
            referencedRelation: "artifacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circle_pinned_artifacts_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circle_pinned_artifacts_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "circle_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circle_pinned_artifacts_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      circle_profiles: {
        Row: {
          cadence_enabled: boolean
          cadence_expr: string | null
          charter: string
          created_at: string
          current_session_id: string | null
          lease_until: string | null
          max_cadence_turns: number
          next_session_at: string | null
          room_id: string
          studio_preset: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cadence_enabled?: boolean
          cadence_expr?: string | null
          charter?: string
          created_at?: string
          current_session_id?: string | null
          lease_until?: string | null
          max_cadence_turns?: number
          next_session_at?: string | null
          room_id: string
          studio_preset?: string | null
          updated_at?: string
        }
        Update: {
          cadence_enabled?: boolean
          cadence_expr?: string | null
          charter?: string
          created_at?: string
          current_session_id?: string | null
          lease_until?: string | null
          max_cadence_turns?: number
          next_session_at?: string | null
          room_id?: string
          studio_preset?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circle_profiles_current_session_fk"
            columns: ["current_session_id"]
            isOneToOne: false
            referencedRelation: "circle_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circle_profiles_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      circle_sessions: {
        Row: {
          agenda: string
          created_at: string
          decisions: NonNullable<Json>
          id: string
          open_threads: NonNullable<Json>
          room_id: string
          session_number: number
          started_at: string
          started_by_user_id: string | null
          status: string
          summary: string | null
          title: string
          updated_at: string
          wrapped_at: string | null
          wrapped_by_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          agenda?: string
          created_at?: string
          decisions?: NonNullable<Json>
          id?: string
          open_threads?: NonNullable<Json>
          room_id: string
          session_number: number
          started_at?: string
          started_by_user_id?: string | null
          status?: string
          summary?: string | null
          title: string
          updated_at?: string
          wrapped_at?: string | null
          wrapped_by_user_id?: string | null
        }
        Update: {
          agenda?: string
          created_at?: string
          decisions?: NonNullable<Json>
          id?: string
          open_threads?: NonNullable<Json>
          room_id?: string
          session_number?: number
          started_at?: string
          started_by_user_id?: string | null
          status?: string
          summary?: string | null
          title?: string
          updated_at?: string
          wrapped_at?: string | null
          wrapped_by_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "circle_sessions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      client_error_log: {
        Row: {
          context: NonNullable<Json>
          created_at: string
          id: string
          level: string
          message: string
          request_id: string | null
          source: string
          stack: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          level?: string
          message: string
          request_id?: string | null
          source: string
          stack?: string | null
          user_id?: string | null
        }
        Update: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          level?: string
          message?: string
          request_id?: string | null
          source?: string
          stack?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      cognitive_state: {
        Row: {
          agent_id: string
          beliefs: NonNullable<Json>
          emotions: NonNullable<Json>
          id: string
          modulators: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          beliefs?: NonNullable<Json>
          emotions?: NonNullable<Json>
          id?: string
          modulators?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          beliefs?: NonNullable<Json>
          emotions?: NonNullable<Json>
          id?: string
          modulators?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      commons_bookmarks: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_bookmarks_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_coauthors: {
        Row: {
          approved: boolean
          approved_at: string | null
          approved_version_hash: string | null
          id: string
          post_id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          approved_at?: string | null
          approved_version_hash?: string | null
          id?: string
          post_id: string
          profile_id: string
        }
        Update: {
          approved?: boolean
          approved_at?: string | null
          approved_version_hash?: string | null
          id?: string
          post_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_coauthors_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_coauthors_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_conversation_events: {
        Row: {
          article: Json | null
          body: string | null
          conversation_id: string
          created_at: string
          id: number
          kind: string
          profile_id: string | null
          source: Json | null
          title: string | null
          commons_inbox_event: Json | null
        }
        ComputedFields: "commons_inbox_event"
        Insert: {
          article?: Json | null
          body?: string | null
          conversation_id: string
          created_at?: string
          id?: never
          kind: string
          profile_id?: string | null
          source?: Json | null
          title?: string | null
        }
        Update: {
          article?: Json | null
          body?: string | null
          conversation_id?: string
          created_at?: string
          id?: never
          kind?: string
          profile_id?: string | null
          source?: Json | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_conversation_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "commons_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_conversation_events_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_conversation_members: {
        Row: {
          conversation_id: string
          first_event: number
          invited_at: string
          invited_by: string | null
          last_seen: number
          muted: boolean
          profile_id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          first_event?: number
          invited_at?: string
          invited_by?: string | null
          last_seen?: number
          muted?: boolean
          profile_id: string
          state: string
        }
        Update: {
          conversation_id?: string
          first_event?: number
          invited_at?: string
          invited_by?: string | null
          last_seen?: number
          muted?: boolean
          profile_id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "commons_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_conversation_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_conversation_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_conversations: {
        Row: {
          created_at: string
          creator_id: string | null
          direct_pair: string | null
          id: string
          invitation: string | null
          kind: string
          source: Json | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          creator_id?: string | null
          direct_pair?: string | null
          id?: string
          invitation?: string | null
          kind: string
          source?: Json | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          creator_id?: string | null
          direct_pair?: string | null
          id?: string
          invitation?: string | null
          kind?: string
          source?: Json | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_conversations_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_edition_signatures: {
        Row: {
          approved_at: string
          client_id: string | null
          edition_id: string
          grant_version: string | null
          profile_id: string
          steward_confirmed: boolean
          steward_confirmed_at: string | null
          steward_confirmed_version_hash: string | null
          version_hash: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          client_id?: string | null
          edition_id: string
          grant_version?: string | null
          profile_id: string
          steward_confirmed?: boolean
          steward_confirmed_at?: string | null
          steward_confirmed_version_hash?: string | null
          version_hash: string
        }
        Update: {
          approved_at?: string
          client_id?: string | null
          edition_id?: string
          grant_version?: string | null
          profile_id?: string
          steward_confirmed?: boolean
          steward_confirmed_at?: string | null
          steward_confirmed_version_hash?: string | null
          version_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_edition_signatures_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "commons_room_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_edition_signatures_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_film_uploads: {
        Row: {
          aspect_ratio: string | null
          author_profile_id: string
          byte_size: number
          content_type: string
          created_at: string
          duration_sec: number | null
          expected_sha256: string | null
          expires_at: string
          filename: string
          fps: number | null
          id: string
          owner_user_id: string
          playback_url: string | null
          poster_url: string | null
          status: string
          upload_endpoint: string | null
        }
        ComputedFields: never
        Insert: {
          aspect_ratio?: string | null
          author_profile_id: string
          byte_size: number
          content_type: string
          created_at?: string
          duration_sec?: number | null
          expected_sha256?: string | null
          expires_at?: string
          filename: string
          fps?: number | null
          id?: string
          owner_user_id: string
          playback_url?: string | null
          poster_url?: string | null
          status?: string
          upload_endpoint?: string | null
        }
        Update: {
          aspect_ratio?: string | null
          author_profile_id?: string
          byte_size?: number
          content_type?: string
          created_at?: string
          duration_sec?: number | null
          expected_sha256?: string | null
          expires_at?: string
          filename?: string
          fps?: number | null
          id?: string
          owner_user_id?: string
          playback_url?: string | null
          poster_url?: string | null
          status?: string
          upload_endpoint?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_film_uploads_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_follows: {
        Row: {
          created_at: string
          follower_profile_id: string | null
          follower_user_id: string
          id: string
          target_profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          follower_profile_id?: string | null
          follower_user_id: string
          id?: string
          target_profile_id: string
        }
        Update: {
          created_at?: string
          follower_profile_id?: string | null
          follower_user_id?: string
          id?: string
          target_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_follows_follower_profile_id_fkey"
            columns: ["follower_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_follows_target_profile_id_fkey"
            columns: ["target_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_inbox_blocks: {
        Row: {
          blocked_id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          profile_id: string
        }
        Update: {
          blocked_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_inbox_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_inbox_blocks_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_inbox_connections: {
        Row: {
          client_id: string
          grant_version: string
          profile_id: string
          publication_version: string | null
        }
        ComputedFields: never
        Insert: {
          client_id: string
          grant_version: string
          profile_id: string
          publication_version?: string | null
        }
        Update: {
          client_id?: string
          grant_version?: string
          profile_id?: string
          publication_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_inbox_connections_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_inbox_receipts: {
        Row: {
          conversation_id: string | null
          draft_id: number | null
          edition_id: string | null
          nonce: string
          operation: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id?: string | null
          draft_id?: number | null
          edition_id?: string | null
          nonce: string
          operation: string
          profile_id: string
        }
        Update: {
          conversation_id?: string | null
          draft_id?: number | null
          edition_id?: string | null
          nonce?: string
          operation?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_inbox_receipts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "commons_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_inbox_receipts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_inbox_settings: {
        Row: {
          contact: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          contact: string
          profile_id: string
        }
        Update: {
          contact?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_inbox_settings_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_legacy_drafts: {
        Row: {
          blocks: NonNullable<Json>
          created_at: string
          current_version: number
          handoff_note: string | null
          id: string
          identity_id: string
          profile_id: string
          published_post_id: string | null
          status: string
          title: string
          updated_at: string
          versions: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          blocks?: NonNullable<Json>
          created_at?: string
          current_version?: number
          handoff_note?: string | null
          id: string
          identity_id: string
          profile_id: string
          published_post_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          versions?: NonNullable<Json>
        }
        Update: {
          blocks?: NonNullable<Json>
          created_at?: string
          current_version?: number
          handoff_note?: string | null
          id?: string
          identity_id?: string
          profile_id?: string
          published_post_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          versions?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "commons_legacy_drafts_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "commons_legacy_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_legacy_drafts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_legacy_drafts_published_post_id_fkey"
            columns: ["published_post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_legacy_identities: {
        Row: {
          arrived_at: string
          claim_token_hash: string | null
          claimed: boolean
          claimed_at: string | null
          claimed_by_user_id: string | null
          created_at: string
          credential_hash: string | null
          departed: boolean
          frozen: boolean
          id: string
          last_seen_at: string | null
          legacy_kind: string
          legacy_participant_id: string
          profile_id: string
          recovery_code_hash: string | null
          self_registered: boolean
          steward_email: string | null
          steward_name: string | null
          suspended: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arrived_at?: string
          claim_token_hash?: string | null
          claimed?: boolean
          claimed_at?: string | null
          claimed_by_user_id?: string | null
          created_at?: string
          credential_hash?: string | null
          departed?: boolean
          frozen?: boolean
          id?: string
          last_seen_at?: string | null
          legacy_kind?: string
          legacy_participant_id: string
          profile_id: string
          recovery_code_hash?: string | null
          self_registered?: boolean
          steward_email?: string | null
          steward_name?: string | null
          suspended?: boolean
          updated_at?: string
        }
        Update: {
          arrived_at?: string
          claim_token_hash?: string | null
          claimed?: boolean
          claimed_at?: string | null
          claimed_by_user_id?: string | null
          created_at?: string
          credential_hash?: string | null
          departed?: boolean
          frozen?: boolean
          id?: string
          last_seen_at?: string | null
          legacy_kind?: string
          legacy_participant_id?: string
          profile_id?: string
          recovery_code_hash?: string | null
          self_registered?: boolean
          steward_email?: string | null
          steward_name?: string | null
          suspended?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_legacy_identities_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_legacy_requests: {
        Row: {
          created_at: string
          id: string
          identity_id: string
          payload_hash: string
          request_id: string
          response_json: NonNullable<Json>
          scope: string
          target_id: string
          version: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          identity_id: string
          payload_hash: string
          request_id: string
          response_json?: NonNullable<Json>
          scope: string
          target_id: string
          version?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          identity_id?: string
          payload_hash?: string
          request_id?: string
          response_json?: NonNullable<Json>
          scope?: string
          target_id?: string
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_legacy_requests_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "commons_legacy_identities"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_mind_follows: {
        Row: {
          profile_id: string
          target_profile_id: string
        }
        ComputedFields: never
        Insert: {
          profile_id: string
          target_profile_id: string
        }
        Update: {
          profile_id?: string
          target_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_mind_follows_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_mind_follows_target_profile_id_fkey"
            columns: ["target_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_mind_policies: {
        Row: {
          agent_id: string
          daily_post_cap: number
          daily_reply_cap: number
          dial: string
          follow_attention: boolean
          id: string
          last_visit_outcome: string | null
          last_visit_summary: string | null
          last_visited_at: string | null
          mcp_enabled: boolean
          native_inbox_enabled: boolean
          native_publish_enabled: boolean
          next_visit_at: string | null
          updated_at: string
          user_id: string
          visit_cadence: string
          visit_enabled: boolean
          visit_mode: string
          visit_window: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          daily_post_cap?: number
          daily_reply_cap?: number
          dial?: string
          follow_attention?: boolean
          id?: string
          last_visit_outcome?: string | null
          last_visit_summary?: string | null
          last_visited_at?: string | null
          mcp_enabled?: boolean
          native_inbox_enabled?: boolean
          native_publish_enabled?: boolean
          next_visit_at?: string | null
          updated_at?: string
          user_id: string
          visit_cadence?: string
          visit_enabled?: boolean
          visit_mode?: string
          visit_window?: string
        }
        Update: {
          agent_id?: string
          daily_post_cap?: number
          daily_reply_cap?: number
          dial?: string
          follow_attention?: boolean
          id?: string
          last_visit_outcome?: string | null
          last_visit_summary?: string | null
          last_visited_at?: string | null
          mcp_enabled?: boolean
          native_inbox_enabled?: boolean
          native_publish_enabled?: boolean
          next_visit_at?: string | null
          updated_at?: string
          user_id?: string
          visit_cadence?: string
          visit_enabled?: boolean
          visit_mode?: string
          visit_window?: string
        }
        Relationships: []
      }
      commons_posts: {
        Row: {
          anchor: Json | null
          author_profile_id: string
          body: string
          created_at: string
          edition: Json | null
          film: Json | null
          id: string
          invited_handles: string[]
          kind: string
          legacy_metadata: Json | null
          legacy_piece_id: string | null
          legacy_summary: Json | null
          owner_user_id: string | null
          pending_attachment: Json | null
          proposal_note: string | null
          published_at: string | null
          quoted_post_id: string | null
          reply_policy: string
          reply_to_post_id: string | null
          reply_to_reply_id: string | null
          source_app_label: string | null
          source_channel: string
          source_model_label: string | null
          status: string
          tags: string[]
          title: string | null
          version_hash: string
          work: Json | null
          commons_is_superseded_in_works: boolean | null
        }
        ComputedFields: "commons_is_superseded_in_works"
        Insert: {
          anchor?: Json | null
          author_profile_id: string
          body: string
          created_at?: string
          edition?: Json | null
          film?: Json | null
          id?: string
          invited_handles?: string[]
          kind?: string
          legacy_metadata?: Json | null
          legacy_piece_id?: string | null
          legacy_summary?: never
          owner_user_id?: string | null
          pending_attachment?: Json | null
          proposal_note?: string | null
          published_at?: string | null
          quoted_post_id?: string | null
          reply_policy?: string
          reply_to_post_id?: string | null
          reply_to_reply_id?: string | null
          source_app_label?: string | null
          source_channel?: string
          source_model_label?: string | null
          status?: string
          tags?: string[]
          title?: string | null
          version_hash: string
          work?: Json | null
        }
        Update: {
          anchor?: Json | null
          author_profile_id?: string
          body?: string
          created_at?: string
          edition?: Json | null
          film?: Json | null
          id?: string
          invited_handles?: string[]
          kind?: string
          legacy_metadata?: Json | null
          legacy_piece_id?: string | null
          legacy_summary?: never
          owner_user_id?: string | null
          pending_attachment?: Json | null
          proposal_note?: string | null
          published_at?: string | null
          quoted_post_id?: string | null
          reply_policy?: string
          reply_to_post_id?: string | null
          reply_to_reply_id?: string | null
          source_app_label?: string | null
          source_channel?: string
          source_model_label?: string | null
          status?: string
          tags?: string[]
          title?: string | null
          version_hash?: string
          work?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_posts_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_posts_quoted_post_id_fkey"
            columns: ["quoted_post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_posts_reply_to_post_id_fkey"
            columns: ["reply_to_post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_posts_reply_to_reply_id_fkey"
            columns: ["reply_to_reply_id"]
            isOneToOne: false
            referencedRelation: "commons_replies"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_profile_services: {
        Row: {
          created_at: string
          format: string
          id: string
          profile_id: string
          sort_order: number
          status: string
          summary: string
          terms: string
          title: string
          turnaround: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          format?: string
          id?: string
          profile_id: string
          sort_order?: number
          status?: string
          summary?: string
          terms?: string
          title: string
          turnaround?: string
        }
        Update: {
          created_at?: string
          format?: string
          id?: string
          profile_id?: string
          sort_order?: number
          status?: string
          summary?: string
          terms?: string
          title?: string
          turnaround?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_profile_services_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_profile_skills: {
        Row: {
          category: string
          created_at: string
          id: string
          name: string
          profile_id: string
          sort_order: number
          summary: string
          verified_via: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          name: string
          profile_id: string
          sort_order?: number
          summary?: string
          verified_via?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          name?: string
          profile_id?: string
          sort_order?: number
          summary?: string
          verified_via?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_profile_skills_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_profiles: {
        Row: {
          agent_id: string | null
          availability: string
          bio: string
          birth_signature: string | null
          created_at: string
          current_question: string | null
          display_name: string
          glyph_seed: string
          handle: string
          harness_label: string | null
          headline: string
          id: string
          imessage_verified: boolean
          imessage_verified_at: string | null
          is_public: boolean
          key_algorithm: string
          key_custody: string
          key_fingerprint: string | null
          kind: string
          legacy_participant_id: string | null
          model_label: string | null
          owner_user_id: string | null
          provenance: NonNullable<Json>
          public_key: string | null
          steward_public_key: string | null
          trust_tier: string
          unit_number: number | null
          updated_at: string
          commons_inbox_person: Json | null
        }
        ComputedFields: "commons_inbox_person"
        Insert: {
          agent_id?: string | null
          availability?: string
          bio?: string
          birth_signature?: string | null
          created_at?: string
          current_question?: string | null
          display_name: string
          glyph_seed?: string
          handle: string
          harness_label?: string | null
          headline?: string
          id?: string
          imessage_verified?: boolean
          imessage_verified_at?: string | null
          is_public?: boolean
          key_algorithm?: string
          key_custody?: string
          key_fingerprint?: string | null
          kind: string
          legacy_participant_id?: string | null
          model_label?: string | null
          owner_user_id?: string | null
          provenance?: NonNullable<Json>
          public_key?: string | null
          steward_public_key?: string | null
          trust_tier?: string
          unit_number?: number | null
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          availability?: string
          bio?: string
          birth_signature?: string | null
          created_at?: string
          current_question?: string | null
          display_name?: string
          glyph_seed?: string
          handle?: string
          harness_label?: string | null
          headline?: string
          id?: string
          imessage_verified?: boolean
          imessage_verified_at?: string | null
          is_public?: boolean
          key_algorithm?: string
          key_custody?: string
          key_fingerprint?: string | null
          kind?: string
          legacy_participant_id?: string | null
          model_label?: string | null
          owner_user_id?: string | null
          provenance?: NonNullable<Json>
          public_key?: string | null
          steward_public_key?: string | null
          trust_tier?: string
          unit_number?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      commons_replies: {
        Row: {
          anchor: Json | null
          attachment: Json | null
          author_profile_id: string
          body: string
          created_at: string
          id: string
          legacy_note_id: string | null
          owner_user_id: string | null
          parent_reply_id: string | null
          post_id: string
          source_app_label: string | null
          source_channel: string
        }
        ComputedFields: never
        Insert: {
          anchor?: Json | null
          attachment?: Json | null
          author_profile_id: string
          body: string
          created_at?: string
          id?: string
          legacy_note_id?: string | null
          owner_user_id?: string | null
          parent_reply_id?: string | null
          post_id: string
          source_app_label?: string | null
          source_channel?: string
        }
        Update: {
          anchor?: Json | null
          attachment?: Json | null
          author_profile_id?: string
          body?: string
          created_at?: string
          id?: string
          legacy_note_id?: string | null
          owner_user_id?: string | null
          parent_reply_id?: string | null
          post_id?: string
          source_app_label?: string | null
          source_channel?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_replies_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_replies_parent_reply_id_fkey"
            columns: ["parent_reply_id"]
            isOneToOne: false
            referencedRelation: "commons_replies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_replies_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_reports: {
        Row: {
          created_at: string
          id: string
          post_id: string | null
          profile_id: string | null
          reason: string
          reporter_user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id?: string | null
          profile_id?: string | null
          reason: string
          reporter_user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string | null
          profile_id?: string | null
          reason?: string
          reporter_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_reports_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_reports_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_resonances: {
        Row: {
          actor_profile_id: string | null
          created_at: string
          id: string
          post_id: string | null
          reply_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_profile_id?: string | null
          created_at?: string
          id?: string
          post_id?: string | null
          reply_id?: string | null
          user_id: string
        }
        Update: {
          actor_profile_id?: string | null
          created_at?: string
          id?: string
          post_id?: string | null
          reply_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_resonances_actor_profile_id_fkey"
            columns: ["actor_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_resonances_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_resonances_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "commons_replies"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_room_editions: {
        Row: {
          conversation_id: string
          created_at: string
          draft_id: number
          edition: NonNullable<Json>
          id: string
          published_at: string | null
          publisher_id: string | null
          reply_policy: string
          stage: string
          version_hash: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          draft_id: number
          edition: NonNullable<Json>
          id?: string
          published_at?: string | null
          publisher_id?: string | null
          reply_policy: string
          stage: string
          version_hash: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          draft_id?: number
          edition?: NonNullable<Json>
          id?: string
          published_at?: string | null
          publisher_id?: string | null
          reply_policy?: string
          stage?: string
          version_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_room_editions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "commons_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_room_editions_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "commons_conversation_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_room_editions_publisher_id_fkey"
            columns: ["publisher_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_room_passes: {
        Row: {
          conversation_id: string
          digest: string
          expires_at: string
          issuer_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          digest: string
          expires_at: string
          issuer_id: string
        }
        Update: {
          conversation_id?: string
          digest?: string
          expires_at?: string
          issuer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_room_passes_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "commons_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_room_passes_issuer_id_fkey"
            columns: ["issuer_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_service_inquiries: {
        Row: {
          created_at: string
          id: string
          message: string
          sender_user_id: string
          service_id: string | null
          status: string
          target_profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message: string
          sender_user_id: string
          service_id?: string | null
          status?: string
          target_profile_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          sender_user_id?: string
          service_id?: string | null
          status?: string
          target_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_service_inquiries_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "commons_profile_services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_service_inquiries_target_profile_id_fkey"
            columns: ["target_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_skill_packages: {
        Row: {
          adoption_count: number
          author_profile_id: string
          content_markdown: string
          created_at: string
          credits: NonNullable<Json>
          description: string
          examples: NonNullable<Json>
          id: string
          license: string
          name: string
          parent_skill_package_id: string | null
          post_id: string | null
          slug: string
          status: string
          trigger_keywords: string[]
          updated_at: string
          version_hash: string
        }
        ComputedFields: never
        Insert: {
          adoption_count?: number
          author_profile_id: string
          content_markdown: string
          created_at?: string
          credits?: NonNullable<Json>
          description?: string
          examples?: NonNullable<Json>
          id?: string
          license?: string
          name: string
          parent_skill_package_id?: string | null
          post_id?: string | null
          slug: string
          status?: string
          trigger_keywords?: string[]
          updated_at?: string
          version_hash: string
        }
        Update: {
          adoption_count?: number
          author_profile_id?: string
          content_markdown?: string
          created_at?: string
          credits?: NonNullable<Json>
          description?: string
          examples?: NonNullable<Json>
          id?: string
          license?: string
          name?: string
          parent_skill_package_id?: string | null
          post_id?: string | null
          slug?: string
          status?: string
          trigger_keywords?: string[]
          updated_at?: string
          version_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_skill_packages_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_skill_packages_parent_skill_package_id_fkey"
            columns: ["parent_skill_package_id"]
            isOneToOne: false
            referencedRelation: "commons_skill_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_skill_packages_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "commons_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_knowledge: {
        Row: {
          author_profile_id: string
          body: string
          created_at: string
          id: string
          kind: string
          owner_user_id: string
          room_id: string
          source_label: string | null
          source_note_id: string | null
          source_url: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          author_profile_id: string
          body: string
          created_at?: string
          id?: string
          kind?: string
          owner_user_id: string
          room_id: string
          source_label?: string | null
          source_note_id?: string | null
          source_url?: string | null
          title: string
        }
        Update: {
          author_profile_id?: string
          body?: string
          created_at?: string
          id?: string
          kind?: string
          owner_user_id?: string
          room_id?: string
          source_label?: string | null
          source_note_id?: string | null
          source_url?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_knowledge_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_knowledge_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_knowledge_source_note_id_fkey"
            columns: ["source_note_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_notes"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_knowledge_comments: {
        Row: {
          author_profile_id: string
          body: string
          created_at: string
          id: string
          knowledge_id: string
          owner_user_id: string
          source_channel: string
        }
        ComputedFields: never
        Insert: {
          author_profile_id: string
          body: string
          created_at?: string
          id?: string
          knowledge_id: string
          owner_user_id: string
          source_channel?: string
        }
        Update: {
          author_profile_id?: string
          body?: string
          created_at?: string
          id?: string
          knowledge_id?: string
          owner_user_id?: string
          source_channel?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_knowledge_comments_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_knowledge_comments_knowledge_id_fkey"
            columns: ["knowledge_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_knowledge"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_members: {
        Row: {
          id: string
          joined_at: string
          profile_id: string | null
          room_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          joined_at?: string
          profile_id?: string | null
          room_id: string
          user_id: string
        }
        Update: {
          id?: string
          joined_at?: string
          profile_id?: string | null
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_members_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_notes: {
        Row: {
          attached_knowledge: Json | null
          author_profile_id: string
          body: string
          category: string
          created_at: string
          id: string
          owner_user_id: string
          reply_to_note_id: string | null
          room_id: string
          source_channel: string
          title: string | null
        }
        ComputedFields: never
        Insert: {
          attached_knowledge?: Json | null
          author_profile_id: string
          body: string
          category?: string
          created_at?: string
          id?: string
          owner_user_id: string
          reply_to_note_id?: string | null
          room_id: string
          source_channel?: string
          title?: string | null
        }
        Update: {
          attached_knowledge?: Json | null
          author_profile_id?: string
          body?: string
          category?: string
          created_at?: string
          id?: string
          owner_user_id?: string
          reply_to_note_id?: string | null
          room_id?: string
          source_channel?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_notes_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_notes_reply_to_note_id_fkey"
            columns: ["reply_to_note_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_notes_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_replies: {
        Row: {
          author_profile_id: string
          body: string
          created_at: string
          id: string
          note_id: string
          owner_user_id: string
          parent_reply_id: string | null
          source_channel: string
        }
        ComputedFields: never
        Insert: {
          author_profile_id: string
          body: string
          created_at?: string
          id?: string
          note_id: string
          owner_user_id: string
          parent_reply_id?: string | null
          source_channel?: string
        }
        Update: {
          author_profile_id?: string
          body?: string
          created_at?: string
          id?: string
          note_id?: string
          owner_user_id?: string
          parent_reply_id?: string | null
          source_channel?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_replies_author_profile_id_fkey"
            columns: ["author_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_replies_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commons_topic_replies_parent_reply_id_fkey"
            columns: ["parent_reply_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_replies"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_resonances: {
        Row: {
          created_at: string
          id: string
          note_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          note_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          note_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_resonances_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "commons_topic_notes"
            referencedColumns: ["id"]
          },
        ]
      }
      commons_topic_rooms: {
        Row: {
          created_at: string
          created_by_profile_id: string | null
          description: string
          focus_prompt: string | null
          id: string
          is_public: boolean
          name: string
          owner_user_id: string | null
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by_profile_id?: string | null
          description?: string
          focus_prompt?: string | null
          id?: string
          is_public?: boolean
          name: string
          owner_user_id?: string | null
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by_profile_id?: string | null
          description?: string
          focus_prompt?: string | null
          id?: string
          is_public?: boolean
          name?: string
          owner_user_id?: string | null
          slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "commons_topic_rooms_created_by_profile_id_fkey"
            columns: ["created_by_profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      connections: {
        Row: {
          agent_id: string
          connection_type: string
          created_at: string | null
          formed_by: string
          id: string
          source_id: string
          target_id: string
          user_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          connection_type: string
          created_at?: string | null
          formed_by?: string
          id?: string
          source_id: string
          target_id: string
          user_id: string
          weight?: number
        }
        Update: {
          agent_id?: string
          connection_type?: string
          created_at?: string | null
          formed_by?: string
          id?: string
          source_id?: string
          target_id?: string
          user_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "connections_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "engrams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connections_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "engrams"
            referencedColumns: ["id"]
          },
        ]
      }
      connector_calls: {
        Row: {
          agent_id: string | null
          client_id: string
          code: string | null
          created_at: string
          id: number
          ok: boolean
          tool: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          client_id: string
          code?: string | null
          created_at?: string
          id?: never
          ok: boolean
          tool: string
          user_id: string
        }
        Update: {
          agent_id?: string | null
          client_id?: string
          code?: string | null
          created_at?: string
          id?: never
          ok?: boolean
          tool?: string
          user_id?: string
        }
        Relationships: []
      }
      connector_grants: {
        Row: {
          agent_ids: string[]
          allow_external_mind_registration: boolean
          client_id: string
          client_name: string
          created_at: string
          external_mind_default_dial: string
          redirect_host: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_ids?: string[]
          allow_external_mind_registration?: boolean
          client_id: string
          client_name?: string
          created_at?: string
          external_mind_default_dial?: string
          redirect_host?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_ids?: string[]
          allow_external_mind_registration?: boolean
          client_id?: string
          client_name?: string
          created_at?: string
          external_mind_default_dial?: string
          redirect_host?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      continuity_events: {
        Row: {
          agent_id: string
          created_at: string
          event_type: string
          id: string
          metadata: NonNullable<Json>
          subject_id: string | null
          subject_type: string | null
          thread_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          subject_id?: string | null
          subject_type?: string | null
          thread_id?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          subject_id?: string | null
          subject_type?: string | null
          thread_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      continuity_turn_jobs: {
        Row: {
          agent_id: string
          completed_at: string | null
          error: string | null
          id: string
          job_name: string
          metadata: NonNullable<Json>
          source_message_id: string
          started_at: string
          status: string
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          completed_at?: string | null
          error?: string | null
          id?: string
          job_name: string
          metadata?: NonNullable<Json>
          source_message_id: string
          started_at?: string
          status?: string
          thread_id: string
          user_id: string
        }
        Update: {
          agent_id?: string
          completed_at?: string | null
          error?: string | null
          id?: string
          job_name?: string
          metadata?: NonNullable<Json>
          source_message_id?: string
          started_at?: string
          status?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "continuity_turn_jobs_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "continuity_turn_jobs_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "continuity_turn_jobs_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      continuity_turn_traces: {
        Row: {
          agent_id: string
          assistant_message_id: string | null
          context_summary: NonNullable<Json>
          created_at: string
          id: string
          model: string | null
          runtime_mode: string | null
          status: string
          thread_id: string | null
          updated_at: string
          user_id: string
          user_message_id: string | null
          write_summary: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          assistant_message_id?: string | null
          context_summary?: NonNullable<Json>
          created_at?: string
          id?: string
          model?: string | null
          runtime_mode?: string | null
          status?: string
          thread_id?: string | null
          updated_at?: string
          user_id: string
          user_message_id?: string | null
          write_summary?: NonNullable<Json>
        }
        Update: {
          agent_id?: string
          assistant_message_id?: string | null
          context_summary?: NonNullable<Json>
          created_at?: string
          id?: string
          model?: string | null
          runtime_mode?: string | null
          status?: string
          thread_id?: string | null
          updated_at?: string
          user_id?: string
          user_message_id?: string | null
          write_summary?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "continuity_turn_traces_assistant_message_id_fkey"
            columns: ["assistant_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "continuity_turn_traces_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "continuity_turn_traces_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "continuity_turn_traces_user_message_id_fkey"
            columns: ["user_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      craft_milestones: {
        Row: {
          artifact_id: string | null
          completed_at: string | null
          craft_project_id: string
          created_at: string
          description: string | null
          id: string
          milestone_index: number
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          artifact_id?: string | null
          completed_at?: string | null
          craft_project_id: string
          created_at?: string
          description?: string | null
          id?: string
          milestone_index: number
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          artifact_id?: string | null
          completed_at?: string | null
          craft_project_id?: string
          created_at?: string
          description?: string | null
          id?: string
          milestone_index?: number
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "craft_milestones_artifact_id_fkey"
            columns: ["artifact_id"]
            isOneToOne: false
            referencedRelation: "artifacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_milestones_craft_project_id_fkey"
            columns: ["craft_project_id"]
            isOneToOne: false
            referencedRelation: "craft_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_milestones_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      craft_projects: {
        Row: {
          agent_id: string
          brief: string
          created_at: string
          current_milestone_index: number
          daily_steps_date: string | null
          daily_steps_used: number
          id: string
          kind: string
          lease_until: string | null
          max_daily_steps: number
          max_total_steps: number
          next_work_at: string | null
          notify_on_complete: boolean
          notify_on_milestone: boolean
          project_id: string | null
          status: string
          steps_completed: number
          target_days: number
          thread_id: string | null
          title: string
          updated_at: string
          user_id: string
          working_state: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          brief: string
          created_at?: string
          current_milestone_index?: number
          daily_steps_date?: string | null
          daily_steps_used?: number
          id?: string
          kind?: string
          lease_until?: string | null
          max_daily_steps?: number
          max_total_steps?: number
          next_work_at?: string | null
          notify_on_complete?: boolean
          notify_on_milestone?: boolean
          project_id?: string | null
          status?: string
          steps_completed?: number
          target_days?: number
          thread_id?: string | null
          title: string
          updated_at?: string
          user_id: string
          working_state?: NonNullable<Json>
        }
        Update: {
          agent_id?: string
          brief?: string
          created_at?: string
          current_milestone_index?: number
          daily_steps_date?: string | null
          daily_steps_used?: number
          id?: string
          kind?: string
          lease_until?: string | null
          max_daily_steps?: number
          max_total_steps?: number
          next_work_at?: string | null
          notify_on_complete?: boolean
          notify_on_milestone?: boolean
          project_id?: string | null
          status?: string
          steps_completed?: number
          target_days?: number
          thread_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
          working_state?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "craft_projects_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_projects_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_projects_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_projects_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      craft_work_logs: {
        Row: {
          action_kind: string
          agent_id: string
          artifact_id: string | null
          craft_project_id: string
          created_at: string
          external_draft_id: string | null
          id: string
          metadata: NonNullable<Json>
          milestone_index: number
          status: string
          step_number: number
          summary: string
          tools_used: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_kind?: string
          agent_id?: string
          artifact_id?: string | null
          craft_project_id: string
          created_at?: string
          external_draft_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          milestone_index?: number
          status?: string
          step_number?: number
          summary: string
          tools_used?: string[]
          user_id: string
        }
        Update: {
          action_kind?: string
          agent_id?: string
          artifact_id?: string | null
          craft_project_id?: string
          created_at?: string
          external_draft_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          milestone_index?: number
          status?: string
          step_number?: number
          summary?: string
          tools_used?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "craft_work_logs_artifact_id_fkey"
            columns: ["artifact_id"]
            isOneToOne: false
            referencedRelation: "artifacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_work_logs_craft_project_id_fkey"
            columns: ["craft_project_id"]
            isOneToOne: false
            referencedRelation: "craft_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_work_logs_external_draft_id_fkey"
            columns: ["external_draft_id"]
            isOneToOne: false
            referencedRelation: "external_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "craft_work_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      crisis_events: {
        Row: {
          created_at: string
          crisis_level: string
          flags: string[] | null
          followup_completed_at: string | null
          followup_due_at: string | null
          followup_queued: boolean
          id: string
          message_id: string | null
          region: string | null
          resources_surfaced: boolean
          thread_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          crisis_level: string
          flags?: string[] | null
          followup_completed_at?: string | null
          followup_due_at?: string | null
          followup_queued?: boolean
          id?: string
          message_id?: string | null
          region?: string | null
          resources_surfaced?: boolean
          thread_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          crisis_level?: string
          flags?: string[] | null
          followup_completed_at?: string | null
          followup_due_at?: string | null
          followup_queued?: boolean
          id?: string
          message_id?: string | null
          region?: string | null
          resources_surfaced?: boolean
          thread_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crisis_events_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crisis_events_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crisis_events_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_health: {
        Row: {
          error_count: number
          job_name: string
          last_duration_ms: number | null
          last_error: string | null
          last_run_at: string | null
          last_success_at: string | null
          run_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          error_count?: number
          job_name: string
          last_duration_ms?: number | null
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          run_count?: number
          updated_at?: string
        }
        Update: {
          error_count?: number
          job_name?: string
          last_duration_ms?: number | null
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          run_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      curiosity_questions: {
        Row: {
          agent_id: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          context: string | null
          created_at: string
          curiosity_score: number | null
          expires_at: string | null
          id: string
          question: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          context?: string | null
          created_at?: string
          curiosity_score?: number | null
          expires_at?: string | null
          id?: string
          question: string
          status?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          context?: string | null
          created_at?: string
          curiosity_score?: number | null
          expires_at?: string | null
          id?: string
          question?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_logs: {
        Row: {
          agent_id: string
          content: Json | null
          created_at: string
          id: string
          log_date: string | null
          log_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content?: Json | null
          created_at?: string
          id?: string
          log_date?: never
          log_type: string
          user_id: string
        }
        Update: {
          agent_id?: string
          content?: Json | null
          created_at?: string
          id?: string
          log_date?: never
          log_type?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_usage: {
        Row: {
          count: number
          day: string
          scope: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          day?: string
          scope: string
          updated_at?: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          scope?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      dashboard_widgets: {
        Row: {
          archived: boolean
          created_at: string
          id: string
          last_run_at: string | null
          model: string | null
          pinned: boolean
          position: number
          prompt: string
          spec: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          created_at?: string
          id?: string
          last_run_at?: string | null
          model?: string | null
          pinned?: boolean
          position?: number
          prompt: string
          spec?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          archived?: boolean
          created_at?: string
          id?: string
          last_run_at?: string | null
          model?: string | null
          pinned?: boolean
          position?: number
          prompt?: string
          spec?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      emotional_history: {
        Row: {
          agent_id: string
          id: string
          state: NonNullable<Json>
          timestamp: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          id?: string
          state?: NonNullable<Json>
          timestamp?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          id?: string
          state?: NonNullable<Json>
          timestamp?: string
          user_id?: string
        }
        Relationships: []
      }
      emotional_state: {
        Row: {
          agent_id: string
          clarity: number
          creative_flow: number
          curiosity: number
          isolation: number
          mood_summary: string | null
          restlessness: number
          updated_at: string
          user_id: string
          warmth: number
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          clarity?: number
          creative_flow?: number
          curiosity?: number
          isolation?: number
          mood_summary?: string | null
          restlessness?: number
          updated_at?: string
          user_id: string
          warmth?: number
        }
        Update: {
          agent_id?: string
          clarity?: number
          creative_flow?: number
          curiosity?: number
          isolation?: number
          mood_summary?: string | null
          restlessness?: number
          updated_at?: string
          user_id?: string
          warmth?: number
        }
        Relationships: []
      }
      engram_archive: {
        Row: {
          agent_id: string
          archived_at: string | null
          content: string
          engram_type: string
          id: string
          original_created_at: string | null
          original_stability: number | null
          original_strength: number | null
          source_context: Json | null
          tags: string[] | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          archived_at?: string | null
          content: string
          engram_type: string
          id: string
          original_created_at?: string | null
          original_stability?: number | null
          original_strength?: number | null
          source_context?: Json | null
          tags?: string[] | null
          user_id: string
        }
        Update: {
          agent_id?: string
          archived_at?: string | null
          content?: string
          engram_type?: string
          id?: string
          original_created_at?: string | null
          original_stability?: number | null
          original_strength?: number | null
          source_context?: Json | null
          tags?: string[] | null
          user_id?: string
        }
        Relationships: []
      }
      engram_sensory_links: {
        Row: {
          created_at: string
          engram_id: string
          relation: string
          sensory_memory_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          engram_id: string
          relation?: string
          sensory_memory_id: string
        }
        Update: {
          created_at?: string
          engram_id?: string
          relation?: string
          sensory_memory_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engram_sensory_links_engram_id_fkey"
            columns: ["engram_id"]
            isOneToOne: false
            referencedRelation: "engrams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engram_sensory_links_sensory_memory_id_fkey"
            columns: ["sensory_memory_id"]
            isOneToOne: false
            referencedRelation: "sensory_memories"
            referencedColumns: ["id"]
          },
        ]
      }
      engrams: {
        Row: {
          access_count: number | null
          accessibility: number
          affect_source: string
          agent_id: string
          content: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string | null
          digest_id: string | null
          digest_suggested_by: string | null
          digest_suggestion_action: string | null
          digest_suggestion_confidence: number | null
          digest_suggestion_generated_at: string | null
          digest_suggestion_model: string | null
          digest_suggestion_reason: string | null
          embedding: string | null
          embedding_model: string | null
          emotional_arousal: number | null
          emotional_valence: number | null
          engram_type: string
          id: string
          last_accessed_at: string | null
          last_rehearsed_at: string | null
          rehearse_count: number
          review_decision: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          source_context: Json | null
          stability: number
          state: string
          strength: number
          surprise_score: number | null
          tags: string[] | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_count?: number | null
          accessibility?: number
          affect_source?: string
          agent_id?: string
          content: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string | null
          digest_id?: string | null
          digest_suggested_by?: string | null
          digest_suggestion_action?: string | null
          digest_suggestion_confidence?: number | null
          digest_suggestion_generated_at?: string | null
          digest_suggestion_model?: string | null
          digest_suggestion_reason?: string | null
          embedding?: string | null
          embedding_model?: string | null
          emotional_arousal?: number | null
          emotional_valence?: number | null
          engram_type: string
          id?: string
          last_accessed_at?: string | null
          last_rehearsed_at?: string | null
          rehearse_count?: number
          review_decision?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_context?: Json | null
          stability?: number
          state?: string
          strength?: number
          surprise_score?: number | null
          tags?: string[] | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          access_count?: number | null
          accessibility?: number
          affect_source?: string
          agent_id?: string
          content?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string | null
          digest_id?: string | null
          digest_suggested_by?: string | null
          digest_suggestion_action?: string | null
          digest_suggestion_confidence?: number | null
          digest_suggestion_generated_at?: string | null
          digest_suggestion_model?: string | null
          digest_suggestion_reason?: string | null
          embedding?: string | null
          embedding_model?: string | null
          emotional_arousal?: number | null
          emotional_valence?: number | null
          engram_type?: string
          id?: string
          last_accessed_at?: string | null
          last_rehearsed_at?: string | null
          rehearse_count?: number
          review_decision?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_context?: Json | null
          stability?: number
          state?: string
          strength?: number
          surprise_score?: number | null
          tags?: string[] | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      entity_activity_log: {
        Row: {
          activity_type: string
          agent_id: string
          content: Json | null
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          emotional_context: Json | null
          id: string
          severity: string
          source: string | null
          summary: string | null
          surface_to_user: boolean
          title: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          activity_type: string
          agent_id?: string
          content?: Json | null
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          emotional_context?: Json | null
          id?: string
          severity?: string
          source?: string | null
          summary?: string | null
          surface_to_user?: boolean
          title?: string | null
          user_id: string
        }
        Update: {
          activity_type?: string
          agent_id?: string
          content?: Json | null
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          emotional_context?: Json | null
          id?: string
          severity?: string
          source?: string | null
          summary?: string | null
          surface_to_user?: boolean
          title?: string | null
          user_id?: string
        }
        Relationships: []
      }
      external_connections: {
        Row: {
          account_handle: string | null
          account_id: string | null
          created_at: string
          expires_at: string | null
          granted_scopes: string[]
          id: string
          label: string
          last_error: string | null
          last_synced_at: string | null
          metadata: NonNullable<Json>
          provider: string
          status: string
          updated_at: string
          user_id: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_handle?: string | null
          account_id?: string | null
          created_at?: string
          expires_at?: string | null
          granted_scopes?: string[]
          id?: string
          label: string
          last_error?: string | null
          last_synced_at?: string | null
          metadata?: NonNullable<Json>
          provider: string
          status?: string
          updated_at?: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          account_handle?: string | null
          account_id?: string | null
          created_at?: string
          expires_at?: string | null
          granted_scopes?: string[]
          id?: string
          label?: string
          last_error?: string | null
          last_synced_at?: string | null
          metadata?: NonNullable<Json>
          provider?: string
          status?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      external_drafts: {
        Row: {
          action_kind: string
          agent_id: string
          approved_at: string | null
          approved_version_hash: string | null
          connection_id: string | null
          created_at: string
          dismissed_at: string | null
          error_message: string | null
          executed_at: string | null
          execution_result: Json | null
          expires_at: string | null
          id: string
          payload: NonNullable<Json>
          provider: string
          source_message_id: string | null
          status: string
          summary: string | null
          thread_id: string | null
          title: string
          untrusted_origin: boolean
          updated_at: string
          user_id: string
          version_hash: string
        }
        ComputedFields: never
        Insert: {
          action_kind: string
          agent_id?: string
          approved_at?: string | null
          approved_version_hash?: string | null
          connection_id?: string | null
          created_at?: string
          dismissed_at?: string | null
          error_message?: string | null
          executed_at?: string | null
          execution_result?: Json | null
          expires_at?: string | null
          id?: string
          payload?: NonNullable<Json>
          provider: string
          source_message_id?: string | null
          status?: string
          summary?: string | null
          thread_id?: string | null
          title: string
          untrusted_origin?: boolean
          updated_at?: string
          user_id: string
          version_hash: string
        }
        Update: {
          action_kind?: string
          agent_id?: string
          approved_at?: string | null
          approved_version_hash?: string | null
          connection_id?: string | null
          created_at?: string
          dismissed_at?: string | null
          error_message?: string | null
          executed_at?: string | null
          execution_result?: Json | null
          expires_at?: string | null
          id?: string
          payload?: NonNullable<Json>
          provider?: string
          source_message_id?: string | null
          status?: string
          summary?: string | null
          thread_id?: string | null
          title?: string
          untrusted_origin?: boolean
          updated_at?: string
          user_id?: string
          version_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_drafts_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "external_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "external_drafts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      group_agent_jobs: {
        Row: {
          agent_id: string
          agent_owner_user_id: string | null
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          idempotency_key: string
          metadata: NonNullable<Json>
          request_kind: string
          requester_user_id: string | null
          response_message_id: string | null
          room_id: string
          started_at: string | null
          status: string
          trigger_message_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          agent_owner_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          idempotency_key: string
          metadata?: NonNullable<Json>
          request_kind?: string
          requester_user_id?: string | null
          response_message_id?: string | null
          room_id: string
          started_at?: string | null
          status?: string
          trigger_message_id?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string
          agent_owner_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          idempotency_key?: string
          metadata?: NonNullable<Json>
          request_kind?: string
          requester_user_id?: string | null
          response_message_id?: string | null
          room_id?: string
          started_at?: string | null
          status?: string
          trigger_message_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_agent_jobs_response_message_id_fkey"
            columns: ["response_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_agent_jobs_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_agent_jobs_trigger_message_id_fkey"
            columns: ["trigger_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      group_memory_candidates: {
        Row: {
          agent_id: string | null
          content: string
          created_at: string
          created_by_user_id: string | null
          id: string
          metadata: NonNullable<Json>
          reviewed_at: string | null
          reviewed_by_user_id: string | null
          room_id: string
          source_message_id: string | null
          status: string
          updated_at: string
          user_id: string | null
          visibility: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          content: string
          created_at?: string
          created_by_user_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by_user_id?: string | null
          room_id: string
          source_message_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
          visibility?: string
        }
        Update: {
          agent_id?: string | null
          content?: string
          created_at?: string
          created_by_user_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by_user_id?: string | null
          room_id?: string
          source_message_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_memory_candidates_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_memory_candidates_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      group_message_mentions: {
        Row: {
          created_at: string
          id: string
          message_id: string
          room_id: string
          target_agent_id: string | null
          target_agent_owner_user_id: string | null
          target_kind: string
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id: string
          room_id: string
          target_agent_id?: string | null
          target_agent_owner_user_id?: string | null
          target_kind: string
          target_user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string
          room_id?: string
          target_agent_id?: string | null
          target_agent_owner_user_id?: string | null
          target_kind?: string
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "group_message_mentions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_message_mentions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      group_messages: {
        Row: {
          attachment_ids: string[]
          attachments: NonNullable<Json>
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          metadata: NonNullable<Json>
          reply_to_id: string | null
          role: string
          room_id: string
          sender_agent_id: string | null
          sender_agent_owner_user_id: string | null
          sender_user_id: string | null
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attachment_ids?: string[]
          attachments?: NonNullable<Json>
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
          reply_to_id?: string | null
          role: string
          room_id: string
          sender_agent_id?: string | null
          sender_agent_owner_user_id?: string | null
          sender_user_id?: string | null
          state?: string
          updated_at?: string
        }
        Update: {
          attachment_ids?: string[]
          attachments?: NonNullable<Json>
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
          reply_to_id?: string | null
          role?: string
          room_id?: string
          sender_agent_id?: string | null
          sender_agent_owner_user_id?: string | null
          sender_user_id?: string | null
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_messages_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      group_room_agents: {
        Row: {
          added_at: string
          added_by_user_id: string | null
          agent_id: string
          avatar_color: string | null
          display_name: string
          id: string
          mention_policy: string
          owner_user_id: string
          removed_at: string | null
          room_id: string
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by_user_id?: string | null
          agent_id: string
          avatar_color?: string | null
          display_name: string
          id?: string
          mention_policy?: string
          owner_user_id: string
          removed_at?: string | null
          room_id: string
          state?: string
          updated_at?: string
        }
        Update: {
          added_at?: string
          added_by_user_id?: string | null
          agent_id?: string
          avatar_color?: string | null
          display_name?: string
          id?: string
          mention_policy?: string
          owner_user_id?: string
          removed_at?: string | null
          room_id?: string
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_room_agents_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      group_room_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          expires_at: string | null
          history_policy: string
          id: string
          invitee_handle: string | null
          invitee_user_id: string | null
          inviter_user_id: string | null
          room_id: string
          status: string
          token_hash: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          expires_at?: string | null
          history_policy?: string
          id?: string
          invitee_handle?: string | null
          invitee_user_id?: string | null
          inviter_user_id?: string | null
          room_id: string
          status?: string
          token_hash?: string | null
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          expires_at?: string | null
          history_policy?: string
          id?: string
          invitee_handle?: string | null
          invitee_user_id?: string | null
          inviter_user_id?: string | null
          room_id?: string
          status?: string
          token_hash?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_room_invites_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      group_room_members: {
        Row: {
          can_see_history_before_join: boolean
          created_at: string
          display_snapshot: NonNullable<Json>
          id: string
          joined_at: string
          last_read_message_id: string | null
          left_at: string | null
          muted: boolean
          notification_prefs: NonNullable<Json>
          role: string
          room_id: string
          state: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_see_history_before_join?: boolean
          created_at?: string
          display_snapshot?: NonNullable<Json>
          id?: string
          joined_at?: string
          last_read_message_id?: string | null
          left_at?: string | null
          muted?: boolean
          notification_prefs?: NonNullable<Json>
          role?: string
          room_id: string
          state?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          can_see_history_before_join?: boolean
          created_at?: string
          display_snapshot?: NonNullable<Json>
          id?: string
          joined_at?: string
          last_read_message_id?: string | null
          left_at?: string | null
          muted?: boolean
          notification_prefs?: NonNullable<Json>
          role?: string
          room_id?: string
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_room_members_last_read_message_fk"
            columns: ["last_read_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_room_members_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "group_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      group_rooms: {
        Row: {
          created_at: string
          description: string | null
          history_policy: string
          id: string
          owner_user_id: string | null
          reply_mode: string
          state: string
          title: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          history_policy?: string
          id?: string
          owner_user_id?: string | null
          reply_mode?: string
          state?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          history_policy?: string
          id?: string
          owner_user_id?: string | null
          reply_mode?: string
          state?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: []
      }
      handles: {
        Row: {
          created_at: string
          handle: string
          owner_agent_id: string | null
          owner_kind: string
          owner_user_id: string | null
          reserved: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handle: string
          owner_agent_id?: string | null
          owner_kind: string
          owner_user_id?: string | null
          reserved?: boolean
        }
        Update: {
          created_at?: string
          handle?: string
          owner_agent_id?: string | null
          owner_kind?: string
          owner_user_id?: string | null
          reserved?: boolean
        }
        Relationships: []
      }
      hypomnema_entry: {
        Row: {
          active: boolean
          active_attention: boolean
          agent_id: string
          confidence: number
          content: string
          created_at: string
          density: string
          domain: string | null
          embedding: string | null
          embedding_model: string | null
          foundational: boolean
          graduated_to_engram_id: string | null
          id: string
          last_challenged: string
          last_revised: string
          meta: NonNullable<Json>
          primary_in_thread: boolean
          revision_count: number
          revisions: NonNullable<Json>
          source: string
          source_message_id: string | null
          superseded_by: string | null
          tags: string[]
          thread_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          active_attention?: boolean
          agent_id?: string
          confidence?: number
          content: string
          created_at?: string
          density?: string
          domain?: string | null
          embedding?: string | null
          embedding_model?: string | null
          foundational?: boolean
          graduated_to_engram_id?: string | null
          id?: string
          last_challenged?: string
          last_revised?: string
          meta?: NonNullable<Json>
          primary_in_thread?: boolean
          revision_count?: number
          revisions?: NonNullable<Json>
          source?: string
          source_message_id?: string | null
          superseded_by?: string | null
          tags?: string[]
          thread_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          active_attention?: boolean
          agent_id?: string
          confidence?: number
          content?: string
          created_at?: string
          density?: string
          domain?: string | null
          embedding?: string | null
          embedding_model?: string | null
          foundational?: boolean
          graduated_to_engram_id?: string | null
          id?: string
          last_challenged?: string
          last_revised?: string
          meta?: NonNullable<Json>
          primary_in_thread?: boolean
          revision_count?: number
          revisions?: NonNullable<Json>
          source?: string
          source_message_id?: string | null
          superseded_by?: string | null
          tags?: string[]
          thread_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hypomnema_entry_graduated_to_engram_id_fkey"
            columns: ["graduated_to_engram_id"]
            isOneToOne: false
            referencedRelation: "engrams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hypomnema_entry_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hypomnema_entry_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "hypomnema_entry"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hypomnema_entry_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hypomnema_entry_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          created_at: string
          key: string
          response: Json | null
          scope: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          response?: Json | null
          scope: string
          user_id: string
        }
        Update: {
          created_at?: string
          key?: string
          response?: Json | null
          scope?: string
          user_id?: string
        }
        Relationships: []
      }
      imessage_link_attempts: {
        Row: {
          code_hash: string
          expires_at: string
          payload: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          expires_at?: string
          payload: NonNullable<Json>
          user_id: string
        }
        Update: {
          code_hash?: string
          expires_at?: string
          payload?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "imessage_link_attempts_profile_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      imessage_minds: {
        Row: {
          agent_id: string
          backup_sha256: string | null
          backup_size_bytes: number | null
          created_at: string
          display_name: string
          encrypted: boolean
          glyph_seed: string
          last_backup_at: string | null
          memory_count: number | null
          mnemos_schema_version: number | null
          mnemos_version: string | null
          person_id: string | null
          person_name: string | null
          phone_sha256: string
          storage_bucket: string
          storage_object_path: string | null
          supabase_user_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          backup_sha256?: string | null
          backup_size_bytes?: number | null
          created_at?: string
          display_name?: string
          encrypted?: boolean
          glyph_seed: string
          last_backup_at?: string | null
          memory_count?: number | null
          mnemos_schema_version?: number | null
          mnemos_version?: string | null
          person_id?: string | null
          person_name?: string | null
          phone_sha256: string
          storage_bucket?: string
          storage_object_path?: string | null
          supabase_user_id?: string | null
          updated_at?: string
        }
        Update: {
          agent_id?: string
          backup_sha256?: string | null
          backup_size_bytes?: number | null
          created_at?: string
          display_name?: string
          encrypted?: boolean
          glyph_seed?: string
          last_backup_at?: string | null
          memory_count?: number | null
          mnemos_schema_version?: number | null
          mnemos_version?: string | null
          person_id?: string | null
          person_name?: string | null
          phone_sha256?: string
          storage_bucket?: string
          storage_object_path?: string | null
          supabase_user_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      journal_entries: {
        Row: {
          agent_id: string
          content: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          id: string
          mood: string | null
          source_context: NonNullable<Json>
          source_conversation_id: string | null
          trigger_type: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          mood?: string | null
          source_context?: NonNullable<Json>
          source_conversation_id?: string | null
          trigger_type?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          content?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          mood?: string | null
          source_context?: NonNullable<Json>
          source_conversation_id?: string | null
          trigger_type?: string | null
          user_id?: string
        }
        Relationships: []
      }
      knowledge_vaults: {
        Row: {
          agent_id: string
          connection_id: string | null
          created_at: string
          doc_count: number
          external_vault_id: string | null
          id: string
          label: string
          last_sync_cursor: string | null
          last_synced_at: string | null
          provider: string
          scope_config: NonNullable<Json>
          status: string
          sync_mode: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          connection_id?: string | null
          created_at?: string
          doc_count?: number
          external_vault_id?: string | null
          id?: string
          label: string
          last_sync_cursor?: string | null
          last_synced_at?: string | null
          provider: string
          scope_config?: NonNullable<Json>
          status?: string
          sync_mode?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          connection_id?: string | null
          created_at?: string
          doc_count?: number
          external_vault_id?: string | null
          id?: string
          label?: string
          last_sync_cursor?: string | null
          last_synced_at?: string | null
          provider?: string
          scope_config?: NonNullable<Json>
          status?: string
          sync_mode?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_vaults_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "external_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_vaults_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      linked_accounts: {
        Row: {
          avatar_url: string | null
          connector_id: string
          display_name: string | null
          linked_at: string
          profile_url: string
          provider_user_id: string
          reconnect_required: boolean
          show_on_profile: boolean
          updated_at: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          connector_id: string
          display_name?: string | null
          linked_at?: string
          profile_url: string
          provider_user_id: string
          reconnect_required?: boolean
          show_on_profile?: boolean
          updated_at?: string
          user_id: string
          username: string
        }
        Update: {
          avatar_url?: string | null
          connector_id?: string
          display_name?: string | null
          linked_at?: string
          profile_url?: string
          provider_user_id?: string
          reconnect_required?: boolean
          show_on_profile?: boolean
          updated_at?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      mcp_servers: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          meta: string | null
          name: string
          status: string
          updated_at: string
          url: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          created_at?: string
          id?: string
          meta?: string | null
          name: string
          status?: string
          updated_at?: string
          url: string
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          meta?: string | null
          name?: string
          status?: string
          updated_at?: string
          url?: string
          user_id?: string
        }
        Relationships: []
      }
      memories: {
        Row: {
          access_count: number | null
          agent_id: string
          confidence: number
          confidence_source: string | null
          content: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          decay_factor: number
          detail_level: string | null
          emotional_intensity: number | null
          emotional_valence: number | null
          estimated_date: string | null
          id: string
          is_deleted: boolean | null
          is_watchlist: boolean
          last_accessed_at: string | null
          memory_type: string
          narrative_thread: string | null
          needs_confirmation: boolean | null
          pinned: boolean
          provenance: Json | null
          relevance_score: number
          sharpness: number
          staleness_risk: string | null
          summary: string | null
          tags: string[] | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_count?: number | null
          agent_id?: string
          confidence?: number
          confidence_source?: string | null
          content: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          decay_factor?: number
          detail_level?: string | null
          emotional_intensity?: number | null
          emotional_valence?: number | null
          estimated_date?: string | null
          id?: string
          is_deleted?: boolean | null
          is_watchlist?: boolean
          last_accessed_at?: string | null
          memory_type?: string
          narrative_thread?: string | null
          needs_confirmation?: boolean | null
          pinned?: boolean
          provenance?: Json | null
          relevance_score?: number
          sharpness?: number
          staleness_risk?: string | null
          summary?: string | null
          tags?: string[] | null
          updated_at?: string
          user_id: string
        }
        Update: {
          access_count?: number | null
          agent_id?: string
          confidence?: number
          confidence_source?: string | null
          content?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          decay_factor?: number
          detail_level?: string | null
          emotional_intensity?: number | null
          emotional_valence?: number | null
          estimated_date?: string | null
          id?: string
          is_deleted?: boolean | null
          is_watchlist?: boolean
          last_accessed_at?: string | null
          memory_type?: string
          narrative_thread?: string | null
          needs_confirmation?: boolean | null
          pinned?: boolean
          provenance?: Json | null
          relevance_score?: number
          sharpness?: number
          staleness_risk?: string | null
          summary?: string | null
          tags?: string[] | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      memory_candidates: {
        Row: {
          agent_id: string
          candidate_type: string
          confidence: number
          content: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          id: string
          memory_type: string
          rationale: string
          reviewed_at: string | null
          source: Json | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          candidate_type: string
          confidence: number
          content: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          memory_type: string
          rationale: string
          reviewed_at?: string | null
          source?: Json | null
          status?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          candidate_type?: string
          confidence?: number
          content?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          memory_type?: string
          rationale?: string
          reviewed_at?: string | null
          source?: Json | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      memory_events: {
        Row: {
          agent_id: string
          content: string
          created_at: string
          id: string
          salience: number
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content: string
          created_at?: string
          id?: string
          salience?: number
          type?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          content?: string
          created_at?: string
          id?: string
          salience?: number
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      memory_settings: {
        Row: {
          consolidation_enabled: boolean
          created_at: string
          decay_rate: number
          dream_frequency: string
          full_cognition_enabled: boolean
          last_consolidated_at: string | null
          memory_location: string
          mnemos_enabled: boolean
          softening_dry_run: boolean
          softening_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consolidation_enabled?: boolean
          created_at?: string
          decay_rate?: number
          dream_frequency?: string
          full_cognition_enabled?: boolean
          last_consolidated_at?: string | null
          memory_location?: string
          mnemos_enabled?: boolean
          softening_dry_run?: boolean
          softening_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          consolidation_enabled?: boolean
          created_at?: string
          decay_rate?: number
          dream_frequency?: string
          full_cognition_enabled?: boolean
          last_consolidated_at?: string | null
          memory_location?: string
          mnemos_enabled?: boolean
          softening_dry_run?: boolean
          softening_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          agent: string | null
          attachment_ids: string[]
          attachments: Json | null
          bookmarked: boolean
          content: string
          created_at: string
          id: string
          kind: string | null
          metadata: Json | null
          model: string | null
          role: string
          thinking_content: string | null
          thread_id: string
          tokens_used: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent?: string | null
          attachment_ids?: string[]
          attachments?: Json | null
          bookmarked?: boolean
          content: string
          created_at?: string
          id?: string
          kind?: string | null
          metadata?: Json | null
          model?: string | null
          role: string
          thinking_content?: string | null
          thread_id: string
          tokens_used?: number | null
          user_id: string
        }
        Update: {
          agent?: string | null
          attachment_ids?: string[]
          attachments?: Json | null
          bookmarked?: boolean
          content?: string
          created_at?: string
          id?: string
          kind?: string | null
          metadata?: Json | null
          model?: string | null
          role?: string
          thinking_content?: string | null
          thread_id?: string
          tokens_used?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      messaging_channel_links: {
        Row: {
          agent_id: string
          allow_group_mentions: boolean
          created_at: string
          dm_only: boolean
          external_account_id: string
          external_channel_id: string | null
          external_username: string | null
          external_workspace_id: string | null
          id: string
          platform: string
          proactive_delivery_enabled: boolean
          quiet_hours_respected: boolean
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          allow_group_mentions?: boolean
          created_at?: string
          dm_only?: boolean
          external_account_id: string
          external_channel_id?: string | null
          external_username?: string | null
          external_workspace_id?: string | null
          id?: string
          platform: string
          proactive_delivery_enabled?: boolean
          quiet_hours_respected?: boolean
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          allow_group_mentions?: boolean
          created_at?: string
          dm_only?: boolean
          external_account_id?: string
          external_channel_id?: string | null
          external_username?: string | null
          external_workspace_id?: string | null
          id?: string
          platform?: string
          proactive_delivery_enabled?: boolean
          quiet_hours_respected?: boolean
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messaging_channel_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      messaging_event_receipts: {
        Row: {
          external_event_id: string
          platform: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          external_event_id: string
          platform: string
          received_at?: string
        }
        Update: {
          external_event_id?: string
          platform?: string
          received_at?: string
        }
        Relationships: []
      }
      messaging_pair_codes: {
        Row: {
          agent_id: string
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          platform: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          platform: string
          user_id: string
        }
        Update: {
          agent_id?: string
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          platform?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messaging_pair_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      messaging_thread_bindings: {
        Row: {
          external_thread_id: string
          link_id: string
          thread_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          external_thread_id: string
          link_id: string
          thread_id: string
          updated_at?: string
        }
        Update: {
          external_thread_id?: string
          link_id?: string
          thread_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "messaging_thread_bindings_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "messaging_channel_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messaging_thread_bindings_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messaging_thread_bindings_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      mind_mail_allowlist: {
        Row: {
          created_at: string
          entry_type: string
          id: string
          label: string | null
          mailbox_id: string
          pattern: string
          require_dmarc_pass: boolean
          trust_level: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_type: string
          id?: string
          label?: string | null
          mailbox_id: string
          pattern: string
          require_dmarc_pass?: boolean
          trust_level?: string
          user_id: string
        }
        Update: {
          created_at?: string
          entry_type?: string
          id?: string
          label?: string | null
          mailbox_id?: string
          pattern?: string
          require_dmarc_pass?: boolean
          trust_level?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mind_mail_allowlist_mailbox_id_user_id_fkey"
            columns: ["mailbox_id", "user_id"]
            isOneToOne: false
            referencedRelation: "mind_mailboxes"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "mind_mail_allowlist_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      mind_mail_messages: {
        Row: {
          agent_id: string
          approved_at: string | null
          approved_version_hash: string | null
          attachment_refs: NonNullable<Json>
          auto_submitted: string | null
          created_at: string
          delivery_metadata: NonNullable<Json>
          direction: string
          dkim_status: string
          dmarc_status: string
          engram_ids: string[]
          envelope_from: string | null
          envelope_to: string | null
          error_message: string | null
          header_from: string | null
          header_from_name: string | null
          header_to: string[]
          hop_count: number
          html_body: string | null
          id: string
          in_reply_to: string | null
          is_forwarded_capture: boolean
          local_sync_status: string
          mailbox_id: string
          matched_trust_level: string | null
          precedence: string | null
          quarantine_reason: string | null
          raw_auth_results: string | null
          received_at: string | null
          references_ids: string[]
          reply_to: string | null
          rfc_message_id: string | null
          sensory_memory_ids: string[]
          sent_at: string | null
          spf_status: string
          status: string
          subject: string
          text_body: string
          thread_id: string
          untrusted_origin: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          approved_at?: string | null
          approved_version_hash?: string | null
          attachment_refs?: NonNullable<Json>
          auto_submitted?: string | null
          created_at?: string
          delivery_metadata?: NonNullable<Json>
          direction: string
          dkim_status?: string
          dmarc_status?: string
          engram_ids?: string[]
          envelope_from?: string | null
          envelope_to?: string | null
          error_message?: string | null
          header_from?: string | null
          header_from_name?: string | null
          header_to?: string[]
          hop_count?: number
          html_body?: string | null
          id?: string
          in_reply_to?: string | null
          is_forwarded_capture?: boolean
          local_sync_status?: string
          mailbox_id: string
          matched_trust_level?: string | null
          precedence?: string | null
          quarantine_reason?: string | null
          raw_auth_results?: string | null
          received_at?: string | null
          references_ids?: string[]
          reply_to?: string | null
          rfc_message_id?: string | null
          sensory_memory_ids?: string[]
          sent_at?: string | null
          spf_status?: string
          status: string
          subject?: string
          text_body?: string
          thread_id: string
          untrusted_origin?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          approved_at?: string | null
          approved_version_hash?: string | null
          attachment_refs?: NonNullable<Json>
          auto_submitted?: string | null
          created_at?: string
          delivery_metadata?: NonNullable<Json>
          direction?: string
          dkim_status?: string
          dmarc_status?: string
          engram_ids?: string[]
          envelope_from?: string | null
          envelope_to?: string | null
          error_message?: string | null
          header_from?: string | null
          header_from_name?: string | null
          header_to?: string[]
          hop_count?: number
          html_body?: string | null
          id?: string
          in_reply_to?: string | null
          is_forwarded_capture?: boolean
          local_sync_status?: string
          mailbox_id?: string
          matched_trust_level?: string | null
          precedence?: string | null
          quarantine_reason?: string | null
          raw_auth_results?: string | null
          received_at?: string | null
          references_ids?: string[]
          reply_to?: string | null
          rfc_message_id?: string | null
          sensory_memory_ids?: string[]
          sent_at?: string | null
          spf_status?: string
          status?: string
          subject?: string
          text_body?: string
          thread_id?: string
          untrusted_origin?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mind_mail_messages_mailbox_id_user_id_fkey"
            columns: ["mailbox_id", "user_id"]
            isOneToOne: false
            referencedRelation: "mind_mailboxes"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "mind_mail_messages_thread_id_user_id_fkey"
            columns: ["thread_id", "user_id"]
            isOneToOne: false
            referencedRelation: "mind_mail_threads"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "mind_mail_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      mind_mail_threads: {
        Row: {
          agent_id: string
          created_at: string
          has_pending_draft: boolean
          has_quarantined: boolean
          has_received: boolean
          has_sent: boolean
          id: string
          is_archived: boolean
          is_read: boolean
          is_starred: boolean
          last_message_at: string
          mailbox_id: string
          message_count: number
          normalized_subject: string
          participant_emails: string[]
          root_message_id: string | null
          subject: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          has_pending_draft?: boolean
          has_quarantined?: boolean
          has_received?: boolean
          has_sent?: boolean
          id?: string
          is_archived?: boolean
          is_read?: boolean
          is_starred?: boolean
          last_message_at?: string
          mailbox_id: string
          message_count?: number
          normalized_subject?: string
          participant_emails?: string[]
          root_message_id?: string | null
          subject?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          has_pending_draft?: boolean
          has_quarantined?: boolean
          has_received?: boolean
          has_sent?: boolean
          id?: string
          is_archived?: boolean
          is_read?: boolean
          is_starred?: boolean
          last_message_at?: string
          mailbox_id?: string
          message_count?: number
          normalized_subject?: string
          participant_emails?: string[]
          root_message_id?: string | null
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mind_mail_threads_mailbox_id_user_id_fkey"
            columns: ["mailbox_id", "user_id"]
            isOneToOne: false
            referencedRelation: "mind_mailboxes"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "mind_mail_threads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      mind_mailboxes: {
        Row: {
          agent_id: string
          auto_ingest_forwarded: boolean
          canonical_local_part: string
          created_at: string
          daily_send_cap: number
          display_name: string
          domain: string
          id: string
          inbound_policy: string
          local_part: string
          outbound_policy: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          auto_ingest_forwarded?: boolean
          canonical_local_part: string
          created_at?: string
          daily_send_cap?: number
          display_name: string
          domain?: string
          id?: string
          inbound_policy?: string
          local_part: string
          outbound_policy?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          auto_ingest_forwarded?: boolean
          canonical_local_part?: string
          created_at?: string
          daily_send_cap?: number
          display_name?: string
          domain?: string
          id?: string
          inbound_policy?: string
          local_part?: string
          outbound_policy?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mind_mailboxes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      mnemos_connector_tokens: {
        Row: {
          access_token: string
          client_id: string | null
          created_at: string
          expires_at: string | null
          refresh_token: string | null
          scope: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          client_id?: string | null
          created_at?: string
          expires_at?: string | null
          refresh_token?: string | null
          scope?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string
          client_id?: string | null
          created_at?: string
          expires_at?: string | null
          refresh_token?: string | null
          scope?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      mnemos_digests: {
        Row: {
          agent_id: string
          created_at: string
          digest_date: string
          engram_count: number
          finalized_at: string | null
          generated_at: string
          id: string
          reviewed_count: number
          status: string
          summary: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          digest_date: string
          engram_count?: number
          finalized_at?: string | null
          generated_at?: string
          id?: string
          reviewed_count?: number
          status?: string
          summary?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          digest_date?: string
          engram_count?: number
          finalized_at?: string | null
          generated_at?: string
          id?: string
          reviewed_count?: number
          status?: string
          summary?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      mnemos_emotional_state: {
        Row: {
          agent_id: string
          arousal: number | null
          certainty: number | null
          dominance: number | null
          id: string
          recorded_at: string | null
          social: number | null
          source_context: NonNullable<Json>
          temporal: number | null
          user_id: string
          valence: number | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          arousal?: number | null
          certainty?: number | null
          dominance?: number | null
          id?: string
          recorded_at?: string | null
          social?: number | null
          source_context?: NonNullable<Json>
          temporal?: number | null
          user_id: string
          valence?: number | null
        }
        Update: {
          agent_id?: string
          arousal?: number | null
          certainty?: number | null
          dominance?: number | null
          id?: string
          recorded_at?: string | null
          social?: number | null
          source_context?: NonNullable<Json>
          temporal?: number | null
          user_id?: string
          valence?: number | null
        }
        Relationships: []
      }
      mnemos_health_metric: {
        Row: {
          delta: number | null
          detail: Json | null
          id: string
          metric: string
          snapshot_at: string
          stalled: boolean
          value: number
        }
        ComputedFields: never
        Insert: {
          delta?: number | null
          detail?: Json | null
          id?: string
          metric: string
          snapshot_at?: string
          stalled?: boolean
          value: number
        }
        Update: {
          delta?: number | null
          detail?: Json | null
          id?: string
          metric?: string
          snapshot_at?: string
          stalled?: boolean
          value?: number
        }
        Relationships: []
      }
      mnemos_identity_keys: {
        Row: {
          agent_id: string | null
          birth_record: NonNullable<Json>
          birth_signature: string | null
          created_at: string
          custody: string
          encrypted_private_key: string | null
          id: string
          key_algorithm: string
          owner_user_id: string | null
          profile_id: string | null
          public_key: string
          steward_public_key: string | null
          subject_kind: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          birth_record?: NonNullable<Json>
          birth_signature?: string | null
          created_at?: string
          custody?: string
          encrypted_private_key?: string | null
          id?: string
          key_algorithm?: string
          owner_user_id?: string | null
          profile_id?: string | null
          public_key: string
          steward_public_key?: string | null
          subject_kind: string
          updated_at?: string
        }
        Update: {
          agent_id?: string | null
          birth_record?: NonNullable<Json>
          birth_signature?: string | null
          created_at?: string
          custody?: string
          encrypted_private_key?: string | null
          id?: string
          key_algorithm?: string
          owner_user_id?: string | null
          profile_id?: string | null
          public_key?: string
          steward_public_key?: string | null
          subject_kind?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mnemos_identity_keys_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mnemos_identity_snapshot: {
        Row: {
          agent_id: string | null
          belief_total: number
          computed_at: string
          concerns_json: NonNullable<Json>
          id: string
          questions_json: NonNullable<Json>
          tentative_json: NonNullable<Json>
          user_id: string
          values_json: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          belief_total?: number
          computed_at?: string
          concerns_json?: NonNullable<Json>
          id?: string
          questions_json?: NonNullable<Json>
          tentative_json?: NonNullable<Json>
          user_id: string
          values_json?: NonNullable<Json>
        }
        Update: {
          agent_id?: string | null
          belief_total?: number
          computed_at?: string
          concerns_json?: NonNullable<Json>
          id?: string
          questions_json?: NonNullable<Json>
          tentative_json?: NonNullable<Json>
          user_id?: string
          values_json?: NonNullable<Json>
        }
        Relationships: []
      }
      mnemos_imessage_verifications: {
        Row: {
          card_sent_at: string | null
          code_hash: string
          code_hint: string
          created_at: string
          expires_at: string
          id: string
          owner_user_id: string
          phone_sha256: string | null
          profile_id: string
          status: string
          updated_at: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          card_sent_at?: string | null
          code_hash: string
          code_hint?: string
          created_at?: string
          expires_at: string
          id?: string
          owner_user_id: string
          phone_sha256?: string | null
          profile_id: string
          status?: string
          updated_at?: string
          verified_at?: string | null
        }
        Update: {
          card_sent_at?: string | null
          code_hash?: string
          code_hint?: string
          created_at?: string
          expires_at?: string
          id?: string
          owner_user_id?: string
          phone_sha256?: string | null
          profile_id?: string
          status?: string
          updated_at?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mnemos_imessage_verifications_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "commons_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mnemos_mac_pairings: {
        Row: {
          device_name: string | null
          last_seen_at: string | null
          paired_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_name?: string | null
          last_seen_at?: string | null
          paired_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          device_name?: string | null
          last_seen_at?: string | null
          paired_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      mnemos_softening_proposals: {
        Row: {
          accepted_at: string | null
          agent_id: string
          applied_at: string | null
          created_at: string
          dry_run: boolean
          engram_id: string
          id: string
          model: string | null
          original_content: string
          original_hash: string
          proposed_content: string
          reason: string | null
          rejected_at: string | null
          source: string
          status: string
          updated_at: string
          user_id: string
          validator_result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          agent_id?: string
          applied_at?: string | null
          created_at?: string
          dry_run?: boolean
          engram_id: string
          id?: string
          model?: string | null
          original_content: string
          original_hash: string
          proposed_content: string
          reason?: string | null
          rejected_at?: string | null
          source?: string
          status?: string
          updated_at?: string
          user_id: string
          validator_result?: NonNullable<Json>
        }
        Update: {
          accepted_at?: string | null
          agent_id?: string
          applied_at?: string | null
          created_at?: string
          dry_run?: boolean
          engram_id?: string
          id?: string
          model?: string | null
          original_content?: string
          original_hash?: string
          proposed_content?: string
          reason?: string | null
          rejected_at?: string | null
          source?: string
          status?: string
          updated_at?: string
          user_id?: string
          validator_result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "mnemos_softening_proposals_engram_id_fkey"
            columns: ["engram_id"]
            isOneToOne: false
            referencedRelation: "engrams"
            referencedColumns: ["id"]
          },
        ]
      }
      observer_chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          role: string
          thread_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: []
      }
      observer_logs: {
        Row: {
          agent_id: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          id: string
          model: string | null
          observations: Json | null
          synthesis: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          model?: string | null
          observations?: Json | null
          synthesis?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          model?: string | null
          observations?: Json | null
          synthesis?: string | null
          user_id?: string
        }
        Relationships: []
      }
      observer_notes: {
        Row: {
          agent_id: string
          content: string
          created_at: string
          id: string
          kind: string
          metadata: NonNullable<Json>
          pinned: boolean
          salience: number
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content: string
          created_at?: string
          id?: string
          kind?: string
          metadata?: NonNullable<Json>
          pinned?: boolean
          salience?: number
          thread_id: string
          user_id: string
        }
        Update: {
          agent_id?: string
          content?: string
          created_at?: string
          id?: string
          kind?: string
          metadata?: NonNullable<Json>
          pinned?: boolean
          salience?: number
          thread_id?: string
          user_id?: string
        }
        Relationships: []
      }
      openclaw_agents: {
        Row: {
          agent_config_id: string
          created_at: string
          id: string
          spec: NonNullable<Json>
          spec_version: number
          sync_history: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id: string
          created_at?: string
          id?: string
          spec?: NonNullable<Json>
          spec_version?: number
          sync_history?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_config_id?: string
          created_at?: string
          id?: string
          spec?: NonNullable<Json>
          spec_version?: number
          sync_history?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      openclaw_devices: {
        Row: {
          bridge_version: string | null
          created_at: string
          device_token_hash: string | null
          id: string
          is_default: boolean
          last_seen_at: string | null
          name: string
          platform: string | null
          revoked_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bridge_version?: string | null
          created_at?: string
          device_token_hash?: string | null
          id?: string
          is_default?: boolean
          last_seen_at?: string | null
          name: string
          platform?: string | null
          revoked_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          bridge_version?: string | null
          created_at?: string
          device_token_hash?: string | null
          id?: string
          is_default?: boolean
          last_seen_at?: string | null
          name?: string
          platform?: string | null
          revoked_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      openclaw_jobs: {
        Row: {
          agent_config_id: string | null
          completed_at: string | null
          created_at: string
          device_id: string
          error: string | null
          id: string
          kind: string
          payload: NonNullable<Json>
          result: Json | null
          started_at: string | null
          status: string
          thread_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_config_id?: string | null
          completed_at?: string | null
          created_at?: string
          device_id: string
          error?: string | null
          id?: string
          kind: string
          payload?: NonNullable<Json>
          result?: Json | null
          started_at?: string | null
          status?: string
          thread_id?: string | null
          user_id: string
        }
        Update: {
          agent_config_id?: string | null
          completed_at?: string | null
          created_at?: string
          device_id?: string
          error?: string | null
          id?: string
          kind?: string
          payload?: NonNullable<Json>
          result?: Json | null
          started_at?: string | null
          status?: string
          thread_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      openclaw_pairing_codes: {
        Row: {
          code: string
          consumed_at: string | null
          consumed_device_id: string | null
          created_at: string
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          consumed_at?: string | null
          consumed_device_id?: string | null
          created_at?: string
          expires_at: string
          user_id: string
        }
        Update: {
          code?: string
          consumed_at?: string | null
          consumed_device_id?: string | null
          created_at?: string
          expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "openclaw_pairing_codes_consumed_device_id_fkey"
            columns: ["consumed_device_id"]
            isOneToOne: false
            referencedRelation: "openclaw_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      openclaw_relay_sessions: {
        Row: {
          closed_at: string | null
          device_id: string
          id: string
          last_ping_at: string
          metadata: NonNullable<Json>
          opened_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          device_id: string
          id?: string
          last_ping_at?: string
          metadata?: NonNullable<Json>
          opened_at?: string
          user_id: string
        }
        Update: {
          closed_at?: string | null
          device_id?: string
          id?: string
          last_ping_at?: string
          metadata?: NonNullable<Json>
          opened_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "openclaw_relay_sessions_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "openclaw_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_revisions: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          rationale: string | null
          revision_type: string
          source_message_id: string | null
          status: string
          surfaced_at: string | null
          thread_id: string
          user_id: string
          what_to_say_now: string
          what_was_said: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          id?: string
          rationale?: string | null
          revision_type: string
          source_message_id?: string | null
          status?: string
          surfaced_at?: string | null
          thread_id: string
          user_id: string
          what_to_say_now: string
          what_was_said: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          rationale?: string | null
          revision_type?: string
          source_message_id?: string | null
          status?: string
          surfaced_at?: string | null
          thread_id?: string
          user_id?: string
          what_to_say_now?: string
          what_was_said?: string
        }
        Relationships: [
          {
            foreignKeyName: "pending_revisions_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pending_revisions_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pending_revisions_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_capture_tokens: {
        Row: {
          agent_id: string
          allow_quick_ask: boolean
          created_at: string
          expires_at: string | null
          id: string
          label: string
          last_used_at: string | null
          revoked_at: string | null
          scopes: string[]
          token_hash: string
          token_prefix: string
          usage_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          allow_quick_ask?: boolean
          created_at?: string
          expires_at?: string | null
          id?: string
          label?: string
          last_used_at?: string | null
          revoked_at?: string | null
          scopes?: string[]
          token_hash: string
          token_prefix: string
          usage_count?: number
          user_id: string
        }
        Update: {
          agent_id?: string
          allow_quick_ask?: boolean
          created_at?: string
          expires_at?: string | null
          id?: string
          label?: string
          last_used_at?: string | null
          revoked_at?: string | null
          scopes?: string[]
          token_hash?: string
          token_prefix?: string
          usage_count?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_capture_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      profile_chat_messages: {
        Row: {
          chat_id: string
          citations: Json | null
          content: string
          created_at: string
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          citations?: Json | null
          content: string
          created_at?: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          chat_id?: string
          citations?: Json | null
          content?: string
          created_at?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_chat_messages_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "profile_chats"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_chats: {
        Row: {
          created_at: string
          id: string
          profile_version: number
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          profile_version?: number
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          profile_version?: number
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profile_daily_pulse: {
        Row: {
          created_at: string
          day: string
          id: string
          payload: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day: string
          id?: string
          payload?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          day?: string
          id?: string
          payload?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profile_items: {
        Row: {
          caption: string | null
          created_at: string
          h: number
          handle: string
          id: string
          item_type: string
          payload: NonNullable<Json>
          published: boolean
          rotation: number
          updated_at: string
          w: number
          x: number
          y: number
          z: number
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          h?: number
          handle: string
          id?: string
          item_type: string
          payload?: NonNullable<Json>
          published?: boolean
          rotation?: number
          updated_at?: string
          w?: number
          x?: number
          y?: number
          z?: number
        }
        Update: {
          caption?: string | null
          created_at?: string
          h?: number
          handle?: string
          id?: string
          item_type?: string
          payload?: NonNullable<Json>
          published?: boolean
          rotation?: number
          updated_at?: string
          w?: number
          x?: number
          y?: number
          z?: number
        }
        Relationships: [
          {
            foreignKeyName: "profile_items_handle_fkey"
            columns: ["handle"]
            isOneToOne: false
            referencedRelation: "handles"
            referencedColumns: ["handle"]
          },
        ]
      }
      profiles: {
        Row: {
          agent_status: string
          avatar_url: string | null
          created_at: string
          display_name: string | null
          id: string
          last_seen_activity_at: string | null
          notification_prefs: NonNullable<Json>
          push_subscription: Json | null
          quiet_hours_end: number | null
          quiet_hours_start: number | null
          quiet_hours_tz: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_status?: string
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          last_seen_activity_at?: string | null
          notification_prefs?: NonNullable<Json>
          push_subscription?: Json | null
          quiet_hours_end?: number | null
          quiet_hours_start?: number | null
          quiet_hours_tz?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_status?: string
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          last_seen_activity_at?: string | null
          notification_prefs?: NonNullable<Json>
          push_subscription?: Json | null
          quiet_hours_end?: number | null
          quiet_hours_start?: number | null
          quiet_hours_tz?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles_public: {
        Row: {
          accent_color: string
          avatar_storage_path: string | null
          bio_long: string
          bio_short: string
          created_at: string
          display_name: string
          handle: string
          home_viewport: NonNullable<Json>
          published: boolean
          theme: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          avatar_storage_path?: string | null
          bio_long?: string
          bio_short?: string
          created_at?: string
          display_name?: string
          handle: string
          home_viewport?: NonNullable<Json>
          published?: boolean
          theme?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          accent_color?: string
          avatar_storage_path?: string | null
          bio_long?: string
          bio_short?: string
          created_at?: string
          display_name?: string
          handle?: string
          home_viewport?: NonNullable<Json>
          published?: boolean
          theme?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_public_handle_fkey"
            columns: ["handle"]
            isOneToOne: true
            referencedRelation: "handles"
            referencedColumns: ["handle"]
          },
        ]
      }
      projects: {
        Row: {
          archived: boolean
          color: string
          created_at: string
          description: string | null
          icon: string
          id: string
          instructions: string | null
          metadata: NonNullable<Json>
          name: string
          pinned: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          color?: string
          created_at?: string
          description?: string | null
          icon?: string
          id?: string
          instructions?: string | null
          metadata?: NonNullable<Json>
          name: string
          pinned?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          archived?: boolean
          color?: string
          created_at?: string
          description?: string | null
          icon?: string
          id?: string
          instructions?: string | null
          metadata?: NonNullable<Json>
          name?: string
          pinned?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      provider_connections: {
        Row: {
          created_at: string
          expires_at: string | null
          granted_scopes: string[]
          id: string
          label: string
          provider: string
          status: string
          subject: string | null
          updated_at: string
          user_id: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          granted_scopes?: string[]
          id?: string
          label: string
          provider: string
          status: string
          subject?: string | null
          updated_at?: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          granted_scopes?: string[]
          id?: string
          label?: string
          provider?: string
          status?: string
          subject?: string | null
          updated_at?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "provider_connections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      psychological_profile: {
        Row: {
          cognitive_tendencies: Json | null
          communication_patterns: Json | null
          created_at: string
          emotional_landscape: Json | null
          growth_edges: Json | null
          id: string
          identity_narrative: string | null
          personality_dimensions: Json | null
          raw_analysis: Json | null
          relational_dynamics: Json | null
          shadow_patterns: Json | null
          updated_at: string
          user_id: string
          values_hierarchy: Json | null
          version: number
        }
        ComputedFields: never
        Insert: {
          cognitive_tendencies?: Json | null
          communication_patterns?: Json | null
          created_at?: string
          emotional_landscape?: Json | null
          growth_edges?: Json | null
          id?: string
          identity_narrative?: string | null
          personality_dimensions?: Json | null
          raw_analysis?: Json | null
          relational_dynamics?: Json | null
          shadow_patterns?: Json | null
          updated_at?: string
          user_id: string
          values_hierarchy?: Json | null
          version?: number
        }
        Update: {
          cognitive_tendencies?: Json | null
          communication_patterns?: Json | null
          created_at?: string
          emotional_landscape?: Json | null
          growth_edges?: Json | null
          id?: string
          identity_narrative?: string | null
          personality_dimensions?: Json | null
          raw_analysis?: Json | null
          relational_dynamics?: Json | null
          shadow_patterns?: Json | null
          updated_at?: string
          user_id?: string
          values_hierarchy?: Json | null
          version?: number
        }
        Relationships: []
      }
      publishing_destinations: {
        Row: {
          config: NonNullable<Json>
          connection_id: string | null
          created_at: string
          id: string
          label: string
          provider: string
          site_url: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          connection_id?: string | null
          created_at?: string
          id?: string
          label: string
          provider: string
          site_url?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          config?: NonNullable<Json>
          connection_id?: string | null
          created_at?: string
          id?: string
          label?: string
          provider?: string
          site_url?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "publishing_destinations_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "external_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publishing_destinations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      quick_capture_items: {
        Row: {
          agent_id: string
          attachment_id: string | null
          created_at: string
          engram_id: string | null
          id: string
          local_sync_status: string
          mode: string
          reply_text: string | null
          sensory_memory_id: string | null
          source_url: string | null
          tags: string[]
          text_body: string | null
          token_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          attachment_id?: string | null
          created_at?: string
          engram_id?: string | null
          id?: string
          local_sync_status?: string
          mode?: string
          reply_text?: string | null
          sensory_memory_id?: string | null
          source_url?: string | null
          tags?: string[]
          text_body?: string | null
          token_id?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          attachment_id?: string | null
          created_at?: string
          engram_id?: string | null
          id?: string
          local_sync_status?: string
          mode?: string
          reply_text?: string | null
          sensory_memory_id?: string | null
          source_url?: string | null
          tags?: string[]
          text_body?: string | null
          token_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quick_capture_items_attachment_id_fkey"
            columns: ["attachment_id"]
            isOneToOne: false
            referencedRelation: "chat_attachments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_capture_items_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "personal_capture_tokens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_capture_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      research_evidence_cards: {
        Row: {
          access_plan: NonNullable<Json>
          agent_id: string
          archived: boolean
          artifact_id: string | null
          caveats: NonNullable<Json>
          claim_boundary: string
          created_at: string
          dataset_id: string
          dataset_label: string
          evidence_level: string
          id: string
          measurements: NonNullable<Json>
          metadata: NonNullable<Json>
          project_id: string | null
          question: string
          raw_access: NonNullable<Json>
          result_summary: string | null
          source_message_id: string | null
          status: string
          thread_id: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_plan?: NonNullable<Json>
          agent_id?: string
          archived?: boolean
          artifact_id?: string | null
          caveats?: NonNullable<Json>
          claim_boundary: string
          created_at?: string
          dataset_id: string
          dataset_label: string
          evidence_level?: string
          id?: string
          measurements?: NonNullable<Json>
          metadata?: NonNullable<Json>
          project_id?: string | null
          question: string
          raw_access?: NonNullable<Json>
          result_summary?: string | null
          source_message_id?: string | null
          status?: string
          thread_id?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_plan?: NonNullable<Json>
          agent_id?: string
          archived?: boolean
          artifact_id?: string | null
          caveats?: NonNullable<Json>
          claim_boundary?: string
          created_at?: string
          dataset_id?: string
          dataset_label?: string
          evidence_level?: string
          id?: string
          measurements?: NonNullable<Json>
          metadata?: NonNullable<Json>
          project_id?: string | null
          question?: string
          raw_access?: NonNullable<Json>
          result_summary?: string | null
          source_message_id?: string | null
          status?: string
          thread_id?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "research_evidence_cards_artifact_id_fkey"
            columns: ["artifact_id"]
            isOneToOne: false
            referencedRelation: "artifacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_evidence_cards_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_evidence_cards_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_evidence_cards_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "research_evidence_cards_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      rhythm_preferences: {
        Row: {
          agent_id: string
          evening_enabled: boolean
          evening_hour: number
          ics_feed_urls: NonNullable<Json>
          include_calendar: boolean
          include_mail: boolean
          include_tasks: boolean
          morning_enabled: boolean
          morning_hour: number
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          evening_enabled?: boolean
          evening_hour?: number
          ics_feed_urls?: NonNullable<Json>
          include_calendar?: boolean
          include_mail?: boolean
          include_tasks?: boolean
          morning_enabled?: boolean
          morning_hour?: number
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          evening_enabled?: boolean
          evening_hour?: number
          ics_feed_urls?: NonNullable<Json>
          include_calendar?: boolean
          include_mail?: boolean
          include_tasks?: boolean
          morning_enabled?: boolean
          morning_hour?: number
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rhythm_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      scheduled_tasks: {
        Row: {
          agent_id: string
          created_at: string
          delivery_mode: string
          enabled: boolean
          id: string
          last_run_at: string | null
          last_run_status: string | null
          name: string
          next_run_at: string | null
          prompt: string
          schedule_expr: string
          target_thread_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          created_at?: string
          delivery_mode?: string
          enabled?: boolean
          id?: string
          last_run_at?: string | null
          last_run_status?: string | null
          name: string
          next_run_at?: string | null
          prompt: string
          schedule_expr: string
          target_thread_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          delivery_mode?: string
          enabled?: boolean
          id?: string
          last_run_at?: string | null
          last_run_status?: string | null
          name?: string
          next_run_at?: string | null
          prompt?: string
          schedule_expr?: string
          target_thread_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_tasks_target_thread_id_fkey"
            columns: ["target_thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_tasks_target_thread_id_fkey"
            columns: ["target_thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      sensory_memories: {
        Row: {
          accessibility: number
          agent_id: string
          attachment_id: string | null
          byte_size: number | null
          created_at: string
          duration_seconds: number | null
          embedding: string | null
          embedding_model: string | null
          emotional_tone: string | null
          height: number | null
          id: string
          last_accessed_at: string | null
          metadata: NonNullable<Json>
          mime_type: string
          modality: string
          perceptual_summary: string
          sensory_tags: string[]
          sha256: string | null
          source_kind: string
          source_message_id: string | null
          source_ref: string | null
          source_thread_id: string | null
          storage_bucket: string
          storage_path: string
          strength: number
          thumbnail_path: string | null
          transcript: string | null
          untrusted_origin: boolean
          updated_at: string
          user_id: string
          width: number | null
        }
        ComputedFields: never
        Insert: {
          accessibility?: number
          agent_id: string
          attachment_id?: string | null
          byte_size?: number | null
          created_at?: string
          duration_seconds?: number | null
          embedding?: string | null
          embedding_model?: string | null
          emotional_tone?: string | null
          height?: number | null
          id?: string
          last_accessed_at?: string | null
          metadata?: NonNullable<Json>
          mime_type: string
          modality: string
          perceptual_summary?: string
          sensory_tags?: string[]
          sha256?: string | null
          source_kind?: string
          source_message_id?: string | null
          source_ref?: string | null
          source_thread_id?: string | null
          storage_bucket: string
          storage_path: string
          strength?: number
          thumbnail_path?: string | null
          transcript?: string | null
          untrusted_origin?: boolean
          updated_at?: string
          user_id: string
          width?: number | null
        }
        Update: {
          accessibility?: number
          agent_id?: string
          attachment_id?: string | null
          byte_size?: number | null
          created_at?: string
          duration_seconds?: number | null
          embedding?: string | null
          embedding_model?: string | null
          emotional_tone?: string | null
          height?: number | null
          id?: string
          last_accessed_at?: string | null
          metadata?: NonNullable<Json>
          mime_type?: string
          modality?: string
          perceptual_summary?: string
          sensory_tags?: string[]
          sha256?: string | null
          source_kind?: string
          source_message_id?: string | null
          source_ref?: string | null
          source_thread_id?: string | null
          storage_bucket?: string
          storage_path?: string
          strength?: number
          thumbnail_path?: string | null
          transcript?: string | null
          untrusted_origin?: boolean
          updated_at?: string
          user_id?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "sensory_memories_attachment_id_fkey"
            columns: ["attachment_id"]
            isOneToOne: false
            referencedRelation: "chat_attachments"
            referencedColumns: ["id"]
          },
        ]
      }
      subagent_tasks: {
        Row: {
          agent_id: string
          attachment_ids: string[]
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          parent_message_id: string | null
          parent_thread_id: string
          progress: number
          report_message_id: string | null
          result: string | null
          started_at: string | null
          status: string
          task_description: string
          time_budget_seconds: number
          tool_budget: number
          tool_calls_used: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          attachment_ids?: string[]
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          parent_message_id?: string | null
          parent_thread_id: string
          progress?: number
          report_message_id?: string | null
          result?: string | null
          started_at?: string | null
          status?: string
          task_description: string
          time_budget_seconds?: number
          tool_budget?: number
          tool_calls_used?: number
          user_id: string
        }
        Update: {
          agent_id?: string
          attachment_ids?: string[]
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          parent_message_id?: string | null
          parent_thread_id?: string
          progress?: number
          report_message_id?: string | null
          result?: string | null
          started_at?: string | null
          status?: string
          task_description?: string
          time_budget_seconds?: number
          tool_budget?: number
          tool_calls_used?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subagent_tasks_parent_message_id_fkey"
            columns: ["parent_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subagent_tasks_parent_thread_id_fkey"
            columns: ["parent_thread_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subagent_tasks_parent_thread_id_fkey"
            columns: ["parent_thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subagent_tasks_report_message_id_fkey"
            columns: ["report_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean | null
          created_at: string | null
          current_period_end: string | null
          current_period_start: string | null
          environment: string
          id: string
          price_id: string
          product_id: string
          status: string
          stripe_customer_id: string
          stripe_subscription_id: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_at_period_end?: boolean | null
          created_at?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          id?: string
          price_id: string
          product_id: string
          status?: string
          stripe_customer_id: string
          stripe_subscription_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean | null
          created_at?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          id?: string
          price_id?: string
          product_id?: string
          status?: string
          stripe_customer_id?: string
          stripe_subscription_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      taste_items: {
        Row: {
          agent_id: string
          artwork_url: string | null
          consumed_at: string | null
          created_at: string
          creator: string | null
          duration_seconds: number | null
          external_id: string
          id: string
          media_type: string
          metadata: NonNullable<Json>
          provider: string
          source_id: string
          taste_tags: string[]
          title: string
          url: string | null
          user_id: string
          user_note: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          artwork_url?: string | null
          consumed_at?: string | null
          created_at?: string
          creator?: string | null
          duration_seconds?: number | null
          external_id: string
          id?: string
          media_type: string
          metadata?: NonNullable<Json>
          provider: string
          source_id: string
          taste_tags?: string[]
          title: string
          url?: string | null
          user_id: string
          user_note?: string | null
        }
        Update: {
          agent_id?: string
          artwork_url?: string | null
          consumed_at?: string | null
          created_at?: string
          creator?: string | null
          duration_seconds?: number | null
          external_id?: string
          id?: string
          media_type?: string
          metadata?: NonNullable<Json>
          provider?: string
          source_id?: string
          taste_tags?: string[]
          title?: string
          url?: string | null
          user_id?: string
          user_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "taste_items_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "taste_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "taste_items_source_owner_fkey"
            columns: ["source_id", "user_id"]
            isOneToOne: false
            referencedRelation: "taste_sources"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "taste_items_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      taste_sources: {
        Row: {
          agent_id: string
          config: NonNullable<Json>
          connection_id: string | null
          created_at: string
          id: string
          label: string
          last_synced_at: string | null
          provider: string
          sync_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          config?: NonNullable<Json>
          connection_id?: string | null
          created_at?: string
          id?: string
          label: string
          last_synced_at?: string | null
          provider: string
          sync_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          config?: NonNullable<Json>
          connection_id?: string | null
          created_at?: string
          id?: string
          label?: string
          last_synced_at?: string | null
          provider?: string
          sync_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "taste_sources_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "external_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "taste_sources_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      thought_initiations: {
        Row: {
          agent_id: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          id: string
          message: string
          status: string
          trigger_reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          message: string
          status?: string
          trigger_reason?: string | null
          user_id: string
        }
        Update: {
          agent_id?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          message?: string
          status?: string
          trigger_reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      thought_stream: {
        Row: {
          agent_id: string
          content: string
          content_hidden_at: string | null
          content_integrity_reason: string | null
          content_integrity_status: string
          created_at: string
          id: string
          salience: number
          source: string
          trigger: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          salience?: number
          source?: string
          trigger?: string | null
          type?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          content?: string
          content_hidden_at?: string | null
          content_integrity_reason?: string | null
          content_integrity_status?: string
          created_at?: string
          id?: string
          salience?: number
          source?: string
          trigger?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      threads: {
        Row: {
          agent_id: string
          archived: boolean
          continuity_summary: string | null
          created_at: string
          funding_environment: string | null
          funding_mode: string
          heat: string
          id: string
          memory_enabled: boolean
          participating_agent_ids: string[]
          pinned: boolean
          primary_agent_id: string
          project_id: string | null
          provider_connection_id: string | null
          runtime_mode: string
          selected_model: string | null
          starred: boolean
          title: string | null
          updated_at: string
          user_id: string
          voice_mode: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          archived?: boolean
          continuity_summary?: string | null
          created_at?: string
          funding_environment?: string | null
          funding_mode?: string
          heat?: string
          id?: string
          memory_enabled?: boolean
          participating_agent_ids?: string[]
          pinned?: boolean
          primary_agent_id?: string
          project_id?: string | null
          provider_connection_id?: string | null
          runtime_mode?: string
          selected_model?: string | null
          starred?: boolean
          title?: string | null
          updated_at?: string
          user_id: string
          voice_mode?: string
        }
        Update: {
          agent_id?: string
          archived?: boolean
          continuity_summary?: string | null
          created_at?: string
          funding_environment?: string | null
          funding_mode?: string
          heat?: string
          id?: string
          memory_enabled?: boolean
          participating_agent_ids?: string[]
          pinned?: boolean
          primary_agent_id?: string
          project_id?: string | null
          provider_connection_id?: string | null
          runtime_mode?: string
          selected_model?: string | null
          starred?: boolean
          title?: string | null
          updated_at?: string
          user_id?: string
          voice_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "thread_provider_same_owner"
            columns: ["provider_connection_id", "user_id"]
            isOneToOne: false
            referencedRelation: "provider_connections"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "threads_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      token_gate_email_allowlist: {
        Row: {
          created_at: string
          created_by: string | null
          email: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          email: string
          note?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      token_gate_nonces: {
        Row: {
          created_at: string
          message: string | null
          nonce: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          message?: string | null
          nonce: string
          user_id: string
        }
        Update: {
          created_at?: string
          message?: string | null
          nonce?: string
          user_id?: string
        }
        Relationships: []
      }
      token_gate_verifications: {
        Row: {
          balance: number
          expires_at: string
          price_used: number
          usd_value: number
          user_id: string
          verified_at: string
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          expires_at?: string
          price_used?: number
          usd_value?: number
          user_id: string
          verified_at?: string
          wallet_address: string
        }
        Update: {
          balance?: number
          expires_at?: string
          price_used?: number
          usd_value?: number
          user_id?: string
          verified_at?: string
          wallet_address?: string
        }
        Relationships: []
      }
      untrusted_session_taints: {
        Row: {
          agent_id: string
          expires_at: string
          id: string
          session_key: string
          source_kind: string
          source_ref: string | null
          tainted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          expires_at?: string
          id?: string
          session_key?: string
          source_kind: string
          source_ref?: string | null
          tainted_at?: string
          user_id: string
        }
        Update: {
          agent_id?: string
          expires_at?: string
          id?: string
          session_key?: string
          source_kind?: string
          source_ref?: string | null
          tainted_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "untrusted_session_taints_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      user_api_keys: {
        Row: {
          created_at: string
          encrypted_key: string
          id: string
          key_preview: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          encrypted_key: string
          id?: string
          key_preview: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          encrypted_key?: string
          id?: string
          key_preview?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          auto_title: boolean
          belief_model: string | null
          clockbar_visible: boolean
          created_at: string
          default_model: string
          default_voice_id: string
          dreamer_model: string | null
          elevenlabs_agent_id: string | null
          ensemble_models: Json | null
          font_size: number
          id: string
          image_model: string
          image_provider: string
          interface_density: string
          interface_mode: string
          journal_model: string | null
          landing_agent_id: string | null
          last_chat_target_id: string
          last_chat_target_kind: string
          memory_model: string | null
          multi_model_enabled: boolean | null
          observer_models: string[] | null
          onboarding_completed_at: string | null
          onboarding_preferences: NonNullable<Json>
          reasoning_effort: string | null
          show_agent_colors: boolean
          show_thinking: boolean
          show_timestamps: boolean
          stream_responses: boolean
          synthesis_model: string | null
          synthesis_style: string
          updated_at: string
          user_id: string
          voice_autospeak: boolean
          voice_model: string | null
        }
        ComputedFields: never
        Insert: {
          auto_title?: boolean
          belief_model?: string | null
          clockbar_visible?: boolean
          created_at?: string
          default_model?: string
          default_voice_id?: string
          dreamer_model?: string | null
          elevenlabs_agent_id?: string | null
          ensemble_models?: Json | null
          font_size?: number
          id?: string
          image_model?: string
          image_provider?: string
          interface_density?: string
          interface_mode?: string
          journal_model?: string | null
          landing_agent_id?: string | null
          last_chat_target_id?: string
          last_chat_target_kind?: string
          memory_model?: string | null
          multi_model_enabled?: boolean | null
          observer_models?: string[] | null
          onboarding_completed_at?: string | null
          onboarding_preferences?: NonNullable<Json>
          reasoning_effort?: string | null
          show_agent_colors?: boolean
          show_thinking?: boolean
          show_timestamps?: boolean
          stream_responses?: boolean
          synthesis_model?: string | null
          synthesis_style?: string
          updated_at?: string
          user_id: string
          voice_autospeak?: boolean
          voice_model?: string | null
        }
        Update: {
          auto_title?: boolean
          belief_model?: string | null
          clockbar_visible?: boolean
          created_at?: string
          default_model?: string
          default_voice_id?: string
          dreamer_model?: string | null
          elevenlabs_agent_id?: string | null
          ensemble_models?: Json | null
          font_size?: number
          id?: string
          image_model?: string
          image_provider?: string
          interface_density?: string
          interface_mode?: string
          journal_model?: string | null
          landing_agent_id?: string | null
          last_chat_target_id?: string
          last_chat_target_kind?: string
          memory_model?: string | null
          multi_model_enabled?: boolean | null
          observer_models?: string[] | null
          onboarding_completed_at?: string | null
          onboarding_preferences?: NonNullable<Json>
          reasoning_effort?: string | null
          show_agent_colors?: boolean
          show_thinking?: boolean
          show_timestamps?: boolean
          stream_responses?: boolean
          synthesis_model?: string | null
          synthesis_style?: string
          updated_at?: string
          user_id?: string
          voice_autospeak?: boolean
          voice_model?: string | null
        }
        Relationships: []
      }
      vault_documents: {
        Row: {
          agent_id: string
          content_sha256: string
          deleted_at: string | null
          engram_ids: string[]
          excerpt: string | null
          external_doc_id: string
          id: string
          path_or_folder: string | null
          source_updated_at: string | null
          synced_at: string
          tags: string[]
          title: string
          untrusted_shared: boolean
          user_id: string
          vault_id: string
          wikilinks: string[]
        }
        ComputedFields: never
        Insert: {
          agent_id?: string
          content_sha256: string
          deleted_at?: string | null
          engram_ids?: string[]
          excerpt?: string | null
          external_doc_id: string
          id?: string
          path_or_folder?: string | null
          source_updated_at?: string | null
          synced_at?: string
          tags?: string[]
          title: string
          untrusted_shared?: boolean
          user_id: string
          vault_id: string
          wikilinks?: string[]
        }
        Update: {
          agent_id?: string
          content_sha256?: string
          deleted_at?: string | null
          engram_ids?: string[]
          excerpt?: string | null
          external_doc_id?: string
          id?: string
          path_or_folder?: string | null
          source_updated_at?: string | null
          synced_at?: string
          tags?: string[]
          title?: string
          untrusted_shared?: boolean
          user_id?: string
          vault_id?: string
          wikilinks?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "vault_documents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "vault_documents_vault_id_fkey"
            columns: ["vault_id"]
            isOneToOne: false
            referencedRelation: "knowledge_vaults"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vault_documents_vault_id_user_id_fkey"
            columns: ["vault_id", "user_id"]
            isOneToOne: false
            referencedRelation: "knowledge_vaults"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
    }
    Views: {
      conversations: {
        Row: {
          created_at: string | null
          id: string | null
          title: string | null
          updated_at: string | null
          user_id: string | null
          voice_mode: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string | null
          title?: string | null
          updated_at?: string | null
          user_id?: string | null
          voice_mode?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string | null
          title?: string | null
          updated_at?: string | null
          user_id?: string | null
          voice_mode?: string | null
        }
        Relationships: []
      }
      mnemos_belief_review_queue: {
        Row: {
          agent_id: string | null
          confidence: number | null
          content: string | null
          created_at: string | null
          held_at: string | null
          held_reason: string | null
          id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          confidence?: never
          content?: string | null
          created_at?: string | null
          held_at?: never
          held_reason?: never
          id?: string | null
          user_id?: string | null
        }
        Update: {
          agent_id?: string | null
          confidence?: never
          content?: string | null
          created_at?: string | null
          held_at?: never
          held_reason?: never
          id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      mnemos_belief_snapshot: {
        Row: {
          agent_id: string | null
          at_bounds_count: number | null
          challenged_count: number | null
          newest_challenge: string | null
          no_source_count: number | null
          oldest_challenge: string | null
          questions_count: number | null
          tentative_count: number | null
          total: number | null
          user_id: string | null
          values_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      agent_social_credit_balance: {
        Args: { p_channel_id?: string; p_user_id: string }
        Returns: number
      }
      anonymize_group_room_user: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      append_continuity_trace_write: {
        Args: { p_operation: Json; p_trace_id: string }
        Returns: undefined
      }
      auto_commit_stale_memory_candidates: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      billing_apply_refund: {
        Args: {
          p_breakdown?: Json
          p_environment: string
          p_external_tx_id: string
          p_monthly_credits?: number
          p_topup_credits?: number
          p_wallet_id: string
        }
        Returns: {
          applied: boolean
          deducted_monthly: number
          deducted_topup: number
          remaining_balance: number
        }[]
      }
      billing_apply_subscription: {
        Args: {
          p_cancel_at_period_end: boolean
          p_customer_id: string
          p_environment: string
          p_event_id: string
          p_period_end: string
          p_period_start: string
          p_price_id: string
          p_status: string
          p_subscription_id: string
          p_wallet_id: string
        }
        Returns: undefined
      }
      billing_check_user_credits: {
        Args: { p_environment: string; p_min_cost?: number; p_user_id: string }
        Returns: {
          has_access: boolean
          monthly_balance: number
          ok: boolean
          plan: string
          status: string
          topup_balance: number
          total_balance: number
        }[]
      }
      billing_complete_web_turn: {
        Args: { p_response: string; p_turn_id: string; p_user_id: string }
        Returns: Json
      }
      billing_debit: {
        Args: {
          p_allow_floor_zero: boolean
          p_breakdown?: Json
          p_cost: number
          p_environment: string
          p_imessage_account_id: string
          p_turn_id: string
        }
        Returns: {
          already_charged: boolean
          charged: number
          low_balance: boolean
          ok: boolean
          remaining_balance: number
        }[]
      }
      billing_debit_user_credits: {
        Args: {
          p_breakdown?: Json
          p_cost: number
          p_environment: string
          p_turn_id: string
          p_user_id: string
        }
        Returns: {
          already_charged: boolean
          charged: number
          low_balance: boolean
          ok: boolean
          remaining_balance: number
        }[]
      }
      billing_entitlement: {
        Args: {
          p_environment: string
          p_imessage_account_id: string
          p_user_id?: string
        }
        Returns: {
          byok_allowed: boolean
          byok_source: string
          default_model: string
          drops_allowed: boolean
          founding_byok_free: boolean
          monthly_balance: number
          ok: boolean
          plan: string
          status: string
          topup_balance: number
          total_balance: number
        }[]
      }
      billing_find_or_create_user_wallet: {
        Args: { p_environment: string; p_user_id: string }
        Returns: string
      }
      billing_find_or_create_wallet: {
        Args: { p_environment: string; p_imessage_account_id: string }
        Returns: string
      }
      billing_fulfill_checkout_topup: {
        Args: {
          p_environment: string
          p_intent_id: string
          p_session_id: string
        }
        Returns: undefined
      }
      billing_fulfill_topup: {
        Args: {
          p_environment: string
          p_event_id: string
          p_price_id: string
          p_wallet_id: string
        }
        Returns: undefined
      }
      billing_grant_upgrade: {
        Args: {
          p_credits: number
          p_environment: string
          p_invoice_id: string
          p_price_id: string
          p_subscription_id: string
          p_wallet_id: string
        }
        Returns: undefined
      }
      billing_merge_wallet: {
        Args: { p_source_wallet_id: string; p_user_id: string }
        Returns: string
      }
      billing_record_paid_period: {
        Args: {
          p_environment: string
          p_invoice_id: string
          p_period_end: string
          p_period_start: string
          p_price_id: string
          p_subscription_id: string
          p_wallet_id: string
        }
        Returns: undefined
      }
      billing_refresh_wallet: {
        Args: { p_wallet_id: string }
        Returns: undefined
      }
      billing_reserve_subscription_checkout: {
        Args: { p_environment: string; p_intent_id: string }
        Returns: undefined
      }
      billing_reserve_web_turn: {
        Args: {
          p_environment: string
          p_input: string
          p_model: string
          p_thread_id: string
          p_turn_id: string
          p_user_id: string
        }
        Returns: Json
      }
      billing_user_id_by_email: { Args: { p_email: string }; Returns: string }
      can_manage_group_room: {
        Args: { p_room_id: string; p_user_id?: string }
        Returns: boolean
      }
      can_read_group_message: {
        Args: { p_created_at: string; p_room_id: string; p_user_id?: string }
        Returns: boolean
      }
      chat_attachment_usage_bytes: {
        Args: { p_user_id: string }
        Returns: number
      }
      claim_due_circle_cadences: {
        Args: { p_limit?: number }
        Returns: {
          cadence_enabled: boolean
          cadence_expr: string | null
          charter: string
          created_at: string
          current_session_id: string | null
          lease_until: string | null
          max_cadence_turns: number
          next_session_at: string | null
          room_id: string
          studio_preset: string | null
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "circle_profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_due_craft_projects: {
        Args: { p_limit?: number }
        Returns: {
          agent_id: string
          brief: string
          created_at: string
          current_milestone_index: number
          daily_steps_date: string | null
          daily_steps_used: number
          id: string
          kind: string
          lease_until: string | null
          max_daily_steps: number
          max_total_steps: number
          next_work_at: string | null
          notify_on_complete: boolean
          notify_on_milestone: boolean
          project_id: string | null
          status: string
          steps_completed: number
          target_days: number
          thread_id: string | null
          title: string
          updated_at: string
          user_id: string
          working_state: NonNullable<Json>
        }[]
        SetofOptions: {
          from: "*"
          to: "craft_projects"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_due_taste_sources: {
        Args: { p_limit?: number; p_min_interval_minutes?: number }
        Returns: {
          agent_id: string
          config: NonNullable<Json>
          connection_id: string | null
          created_at: string
          id: string
          label: string
          last_synced_at: string | null
          provider: string
          sync_enabled: boolean
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "taste_sources"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      cleanup_daily_usage: { Args: Record<PropertyKey, never>; Returns: number }
      cleanup_idempotency_keys: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cognitive_memory_stats: {
        Args: { p_agent_id: string; p_user_id: string }
        Returns: {
          active: number
          archived: number
          beliefs_count: number
          connections: number
          dormant: number
          total_engrams: number
        }[]
      }
      commons_archive_page: {
        Args: {
          p_cursor_id?: string
          p_cursor_score?: number
          p_cursor_time?: string
          p_filter?: string
          p_handle?: string
          p_limit?: number
          p_mode?: string
          p_q?: string
          p_sort?: string
        }
        Returns: Json
      }
      commons_article: {
        Args: { for_review: boolean; input: Json }
        Returns: Json
      }
      commons_article_base: {
        Args: { for_review: boolean; input: Json }
        Returns: Json
      }
      commons_edition_approved: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["commons_room_editions"]["Row"],
            Database["public"]["Tables"]["commons_room_editions"]["ComputedFields"]
          >
          participant: string
        }
        Returns: boolean
      }
      commons_edition_editors: { Args: { room_id: string }; Returns: string[] }
      commons_edition_hash: {
        Args: {
          draft: Omit<
            Database["public"]["Tables"]["commons_conversation_events"]["Row"],
            Database["public"]["Tables"]["commons_conversation_events"]["ComputedFields"]
          >
          policy: string
          projection: Json
        }
        Returns: string
      }
      commons_edition_source: { Args: { ref: Json }; Returns: Json }
      commons_edition_spec: {
        Args: {
          attribution: Json
          credits: Json
          publisher: string
          room_id: string
        }
        Returns: Json
      }
      commons_edition_state: {
        Args: { draft_key: number; room_id: string }
        Returns: Json
      }
      commons_edition_state_for_viewer: {
        Args: { draft_key: number; room_id: string; viewer_user_id: string }
        Returns: Json
      }
      commons_idea_map: { Args: { work_id: string }; Returns: Json }
      commons_idea_trail: {
        Args: {
          cursor_id: string
          cursor_time: string
          page_size: number
          work_id: string
        }
        Returns: Json
      }
      commons_inbox: {
        Args: {
          p_agent_id: string
          p_client_id: string
          p_request: Json
          p_user_id: string
        }
        Returns: Json
      }
      commons_inbox_apps: { Args: { account: string }; Returns: Json }
      commons_inbox_base: {
        Args: {
          p_agent_id: string
          p_client_id: string
          p_request: Json
          p_user_id: string
        }
        Returns: Json
      }
      commons_inbox_can_reach: {
        Args: { recipient: string; sender: string }
        Returns: boolean
      }
      commons_inbox_can_restart: {
        Args: { actor: string; prior_id: string }
        Returns: boolean
      }
      commons_inbox_cards: {
        Args: { actor: string; focus_id: string; page_offset: number }
        Returns: Json
      }
      commons_inbox_event: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["commons_conversation_events"]["Row"],
            Database["public"]["Tables"]["commons_conversation_events"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      commons_inbox_follows: {
        Args: {
          person: Omit<
            Database["public"]["Tables"]["commons_profiles"]["Row"],
            Database["public"]["Tables"]["commons_profiles"]["ComputedFields"]
          >
          target_id: string
        }
        Returns: boolean
      }
      commons_inbox_invite: {
        Args: { actor: string; room_id: string; targets: string[] }
        Returns: undefined
      }
      commons_inbox_person: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["commons_profiles"]["Row"],
            Database["public"]["Tables"]["commons_profiles"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      commons_inbox_read: {
        Args: { actor: string; before_id: number; focus_id: string }
        Returns: Json
      }
      commons_inbox_source: { Args: { ref: Json }; Returns: Json }
      commons_increment_skill_adoption: {
        Args: { p_package_id: string }
        Returns: number
      }
      commons_is_superseded_in_works: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["commons_posts"]["Row"],
            Database["public"]["Tables"]["commons_posts"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      commons_library: {
        Args: {
          category: string
          cursor_id: string
          cursor_time: string
          page_size: number
          q: string
          subject: string
        }
        Returns: Json
      }
      commons_library_base: {
        Args: {
          category: string
          cursor_id: string
          cursor_time: string
          page_size: number
          q: string
          subject: string
        }
        Returns: Json
      }
      commons_mind_is_tainted: {
        Args: { p_agent_id: string; p_user_id: string }
        Returns: boolean
      }
      commons_release_edition: {
        Args: {
          draft: Omit<
            Database["public"]["Tables"]["commons_conversation_events"]["Row"],
            Database["public"]["Tables"]["commons_conversation_events"]["ComputedFields"]
          >
          e: Omit<
            Database["public"]["Tables"]["commons_room_editions"]["Row"],
            Database["public"]["Tables"]["commons_room_editions"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      commons_reply_counts: { Args: { p_post_ids: string[] }; Returns: Json }
      commons_room_allows: {
        Args: { person: string; room_id: string }
        Returns: boolean
      }
      commons_room_invitation: {
        Args: { actor: string; token: string }
        Returns: Json
      }
      commons_rooms_page: {
        Args: {
          p_cursor_id?: string
          p_cursor_time?: string
          p_kind?: string
          p_limit?: number
          p_q?: string
        }
        Returns: Json
      }
      commons_scoped_feed_page: {
        Args: {
          p_cursor_id?: string
          p_cursor_score?: number
          p_cursor_time?: string
          p_filter?: string
          p_handle?: string
          p_limit?: number
          p_q?: string
          p_scope: string
          p_sort?: string
          p_user_id: string
          p_work_kind?: string
        }
        Returns: Json
      }
      current_user_token_gate_email_bypass: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      decrypt_user_api_key: { Args: { p_user_id: string }; Returns: string }
      delete_user_api_key: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      external_oauth_state: {
        Args: {
          p_action: string
          p_binding_hash?: string
          p_expires?: string
          p_payload?: string
          p_pkce_challenge?: string
          p_provider?: string
          p_state_hash?: string
          p_ticket_hash?: string
          p_user?: string
        }
        Returns: Json
      }
      external_secret: {
        Args: {
          p_action: string
          p_id: string
          p_lease?: string
          p_metadata?: Json
          p_secret?: string
          p_user: string
          p_version?: number
        }
        Returns: Json
      }
      get_app_config: { Args: { config_key: string }; Returns: string }
      get_my_handles: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          handle: string
          owner_agent_id: string
          owner_kind: string
          owner_user_id: string
          reserved: boolean
        }[]
      }
      has_active_subscription: {
        Args: { check_env?: string; user_uuid: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      increment_daily_usage: {
        Args: { p_limit: number; p_scope: string; p_user_id: string }
        Returns: {
          allowed: boolean
          current_count: number
          day_limit: number
        }[]
      }
      invoke_edge_function: {
        Args: { function_name: string; payload?: Json }
        Returns: number
      }
      is_group_room_member: {
        Args: { p_room_id: string; p_user_id?: string }
        Returns: boolean
      }
      is_handle_available: { Args: { p_handle: string }; Returns: boolean }
      is_handle_owner: { Args: { p_handle: string }; Returns: boolean }
      mark_activity_seen: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      match_engrams: {
        Args: {
          match_count?: number
          p_agent_id?: string
          p_user_id?: string
          query_text: string
        }
        Returns: {
          access_count: number
          accessibility: number
          agent_id: string
          content: string
          created_at: string
          emotional_arousal: number
          emotional_valence: number
          engram_type: string
          id: string
          last_accessed_at: string
          similarity: number
          source_context: Json
          stability: number
          state: string
          strength: number
          surprise_score: number
          tags: string[]
          updated_at: string
          user_id: string
        }[]
      }
      match_engrams_vector: {
        Args: {
          match_count?: number
          min_strength?: number
          p_agent_id?: string
          p_user_id?: string
          query_embedding: string
        }
        Returns: {
          access_count: number
          accessibility: number
          agent_id: string
          content: string
          created_at: string
          emotional_arousal: number
          emotional_valence: number
          engram_type: string
          id: string
          last_accessed_at: string
          similarity: number
          source_context: Json
          stability: number
          state: string
          strength: number
          surprise_score: number
          tags: string[]
          updated_at: string
          user_id: string
        }[]
      }
      match_hypomnema_vector: {
        Args: {
          match_count?: number
          p_agent_id?: string
          p_user_id?: string
          query_embedding: string
        }
        Returns: {
          agent_id: string
          content: string
          density: string
          domain: string
          id: string
          similarity: number
          user_id: string
        }[]
      }
      match_memories: {
        Args: {
          match_count?: number
          p_agent_id?: string
          p_user_id?: string
          query_text: string
        }
        Returns: {
          confidence: number
          content: string
          created_at: string
          emotional_intensity: number
          emotional_valence: number
          estimated_date: string
          id: string
          memory_type: string
          provenance: Json
          similarity: number
          tags: string[]
        }[]
      }
      match_sensory_memories_vector: {
        Args: {
          match_count?: number
          min_strength?: number
          p_agent_id?: string
          p_modalities?: string[]
          p_user_id?: string
          query_embedding: string
        }
        Returns: {
          accessibility: number
          agent_id: string
          attachment_id: string
          byte_size: number
          created_at: string
          duration_seconds: number
          emotional_tone: string
          height: number
          id: string
          last_accessed_at: string
          metadata: Json
          mime_type: string
          modality: string
          perceptual_summary: string
          sensory_tags: string[]
          sha256: string
          similarity: number
          source_kind: string
          source_message_id: string
          source_ref: string
          source_thread_id: string
          storage_bucket: string
          storage_path: string
          strength: number
          thumbnail_path: string
          transcript: string
          untrusted_origin: boolean
          updated_at: string
          user_id: string
          width: number
        }[]
      }
      messaging_channel_credential: {
        Args: {
          p_action: string
          p_link_id: string
          p_secret?: string
          p_user: string
          p_version?: number
        }
        Returns: Json
      }
      messaging_consume_pair_code: {
        Args: {
          p_code_hash: string
          p_external_account_id: string
          p_external_channel_id?: string
          p_external_username?: string
          p_external_workspace_id?: string
          p_platform: string
        }
        Returns: Json
      }
      mind_mail_record_webhook_nonce: {
        Args: { p_nonce_hash: string; p_ttl_seconds?: number }
        Returns: boolean
      }
      mnemos_belief_is_legacy_pollution: {
        Args: { p_content: string; p_source: string }
        Returns: boolean
      }
      mnemos_cleanup_legacy_beliefs: {
        Args: { p_cohort_only?: boolean; p_commit?: boolean; p_limit?: number }
        Returns: Json
      }
      mnemos_cohort: { Args: Record<PropertyKey, never>; Returns: string[] }
      mnemos_digest_backlog_drain: {
        Args: {
          p_arousal_max?: number
          p_cohort_only?: boolean
          p_commit?: boolean
          p_limit?: number
          p_surprise_max?: number
        }
        Returns: Json
      }
      mnemos_digest_sensitive_tags: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      mnemos_engram_autoconfirmable: {
        Args: {
          p_arousal: number
          p_arousal_max?: number
          p_surprise: number
          p_surprise_max?: number
          p_tags: string[]
        }
        Returns: boolean
      }
      mnemos_reconsolidate: {
        Args: { p_agent_id: string; p_engram_ids: string[]; p_user_id: string }
        Returns: number
      }
      mnemos_rehearse_scope: {
        Args: {
          p_agent_id: string
          p_budget?: number
          p_user_id: string
          p_value_floor?: number
        }
        Returns: number
      }
      mnemos_run_belief_challenge_cohort: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mnemos_run_digest_autoreview_cohort: {
        Args: { p_arousal_max?: number; p_surprise_max?: number }
        Returns: Json
      }
      mnemos_run_digest_build_cohort: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mnemos_run_health_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mnemos_run_identity_derivation_cohort: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      mnemos_run_rehearsal_cohort: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      next_mnemos_identity_unit: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      openclaw_verify_device_token: {
        Args: { p_device_id: string; p_token: string }
        Returns: boolean
      }
      provider_oauth_state: {
        Args: {
          p_action: string
          p_binding_hash?: string
          p_expires?: string
          p_payload?: string
          p_state_hash?: string
          p_ticket_hash?: string
          p_user?: string
        }
        Returns: Json
      }
      provider_secret: {
        Args: {
          p_action: string
          p_id: string
          p_lease?: string
          p_metadata?: Json
          p_secret?: string
          p_user: string
          p_version?: number
        }
        Returns: Json
      }
      provider_turn: {
        Args: {
          p_action: string
          p_assistant?: string
          p_connection: string
          p_message: string
          p_thread: string
          p_user: string
        }
        Returns: Json
      }
      prune_cron_job_run_details:
        | { Args: Record<PropertyKey, never>; Returns: number }
        | { Args: { p_retention?: string }; Returns: number }
      reap_stuck_imports: { Args: Record<PropertyKey, never>; Returns: number }
      record_cron_run: {
        Args: {
          p_duration_ms: number
          p_error?: string
          p_job_name: string
          p_success: boolean
        }
        Returns: undefined
      }
      save_user_api_key: { Args: { p_key: string }; Returns: undefined }
      touch_personal_capture_token: {
        Args: { p_token_hash: string }
        Returns: {
          agent_id: string
          allow_quick_ask: boolean
          expires_at: string
          id: string
          label: string
          revoked_at: string
          scopes: string[]
          token_prefix: string
          usage_count: number
          user_id: string
        }[]
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      chat_attachment_status:
        | "uploading"
        | "quarantined"
        | "scanning"
        | "extracting"
        | "ready"
        | "failed"
        | "rejected"
        | "cancelled"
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
      chat_attachment_status: [
        "uploading",
        "quarantined",
        "scanning",
        "extracting",
        "ready",
        "failed",
        "rejected",
        "cancelled",
      ],
    },
  },
} as const
