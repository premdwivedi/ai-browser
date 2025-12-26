"""
AI-powered prompt generator for converting workflow steps to MCP tool invocations.
Uses OpenAI to understand workflow intent and generate appropriate MCP operations.
"""
import os
import json
import logging
from typing import Dict, List, Optional, Any

logger = logging.getLogger(__name__)

try:
    import openai
    OPENAI_AVAILABLE = True
except ImportError:
    OPENAI_AVAILABLE = False
    logger.warning("OpenAI library not installed. Install with: pip install openai")


class MCPPromptGenerator:
    """Generates MCP tool invocations from workflow steps using AI."""
    
    def __init__(self):
        self.api_key = os.getenv('OPENAI_API_KEY')
        self.model = os.getenv('OPENAI_MODEL', 'gpt-4o-mini')
        self.client = None
        
        if OPENAI_AVAILABLE and self.api_key:
            try:
                self.client = openai.OpenAI(api_key=self.api_key)
                logger.info("OpenAI client initialized for MCP prompt generation")
            except Exception as e:
                logger.error(f"Failed to initialize OpenAI client: {e}")
                self.client = None
        else:
            if not OPENAI_AVAILABLE:
                logger.warning("OpenAI library not available. Install with: pip install openai")
            if not self.api_key:
                logger.warning("OPENAI_API_KEY not set. AI-powered MCP conversion will be disabled.")
    
    def is_available(self) -> bool:
        """Check if AI-powered conversion is available."""
        return self.client is not None
    
    def generate_mcp_operations(
        self,
        steps: List[Dict[str, Any]],
        variables: Optional[Dict[str, str]] = None,
        available_tools: Optional[List[str]] = None
    ) -> List[Dict[str, Any]]:
        """
        Generate MCP operations from workflow steps using AI.
        
        Args:
            steps: List of workflow steps
            variables: Variable values for this execution
            available_tools: List of available MCP tools (e.g., ['send_email', 'search_emails'])
        
        Returns:
            List of MCP operation dictionaries
        """
        if not self.is_available():
            logger.warning("AI-powered conversion not available, returning empty operations")
            return []
        
        try:
            # Prepare workflow context
            workflow_summary = self._summarize_workflow(steps, variables)
            
            # Generate prompt for AI
            prompt = self._build_prompt(workflow_summary, available_tools or [])
            
            # Call OpenAI
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {
                        "role": "system",
                        "content": self._get_system_prompt()
                    },
                    {
                        "role": "user",
                        "content": prompt
                    }
                ],
                temperature=0.1,  # Low temperature for consistent, structured output
                response_format={"type": "json_object"}  # Force JSON response
            )
            
            # Parse response
            content = response.choices[0].message.content
            try:
                result = json.loads(content)
                operations = result.get('operations', [])
                
                # Log reasoning if provided
                if 'reasoning' in result:
                    logger.debug(f"AI reasoning: {result['reasoning']}")
                
                logger.info(f"Generated {len(operations)} MCP operations using AI")
                
                # Validate and normalize operations
                validated_operations = []
                for op in operations:
                    if self._validate_operation(op):
                        validated_operations.append(op)
                    else:
                        logger.warning(f"Invalid operation structure: {op}")
                
                return validated_operations
            except json.JSONDecodeError as e:
                logger.error(f"Failed to parse AI response as JSON: {e}. Response: {content[:200]}")
                return []
            
        except Exception as e:
            error_msg = str(e)
            # Don't log full traceback for billing/rate limit errors
            if 'billing' in error_msg.lower() or '429' in error_msg or 'rate limit' in error_msg.lower():
                logger.warning(f"AI-powered conversion unavailable: {error_msg}. Falling back to rule-based conversion.")
            else:
                logger.error(f"Failed to generate MCP operations with AI: {e}", exc_info=True)
            return []
    
    def _summarize_workflow(
        self,
        steps: List[Dict[str, Any]],
        variables: Optional[Dict[str, str]] = None
    ) -> str:
        """Create a natural language summary of the workflow."""
        summary_parts = []
        
        # Add variable context
        if variables:
            summary_parts.append(f"Variables provided: {', '.join(f'{k}={v[:50]}' for k, v in variables.items())}")
        
        # Summarize steps
        step_descriptions = []
        for i, step in enumerate(steps[:20]):  # Limit to first 20 steps for token efficiency
            step_type = step.get('type', 'unknown')
            description = f"Step {i+1}: {step_type}"
            
            if step_type == 'navigate':
                url = step.get('url', '')
                description += f" to {url}"
            elif step_type == 'click':
                selector = step.get('selector_hint', '')
                element_text = step.get('element', {}).get('text', '')
                description += f" on '{element_text or selector}'"
            elif step_type == 'type':
                text = step.get('text', '')
                var_name = step.get('variable_name', '')
                if var_name:
                    description += f" {var_name}: '{text[:50]}'"
                else:
                    description += f" '{text[:50]}'"
            
            step_descriptions.append(description)
        
        if len(steps) > 20:
            step_descriptions.append(f"... and {len(steps) - 20} more steps")
        
        summary_parts.append("Workflow steps:\n" + "\n".join(step_descriptions))
        
        return "\n".join(summary_parts)
    
    def _build_prompt(
        self,
        workflow_summary: str,
        available_tools: List[str]
    ) -> str:
        """Build the prompt for AI."""
        tools_list = ", ".join(available_tools) if available_tools else "send_email, search_emails, read_email"
        
        return f"""Analyze the following workflow and generate MCP (Model Context Protocol) tool invocations.

{workflow_summary}

Available MCP tools: {tools_list}

Based on the workflow steps, identify what actions the user is trying to perform and convert them into MCP tool calls.

For Gmail workflows using claude-post MCP server, the available tools are:
- "send-email": Send an email. Parameters: to (array of strings), subject (string), content (string), cc (optional array)
- "search-emails": Search emails. Parameters: start_date, end_date, keyword, folder
- "get-email-content": Get email content. Parameters: email_id
- "count-daily-emails": Count emails. Parameters: start_date, end_date

Return a JSON object with this structure:
{{
  "operations": [
    {{
      "server": "gmail",
      "operation": "send-email",
      "parameters": {{
        "to": ["recipient@example.com"],
        "subject": "Email subject",
        "content": "Email body text"
      }},
      "description": "Brief description of what this operation does"
    }}
  ],
  "reasoning": "Brief explanation of how the workflow was interpreted"
}}

IMPORTANT: For send-email, the "to" parameter must be an array of strings, and use "content" (not "body") for the email body.

If variables are provided, use them in the parameters. If the workflow doesn't match any available tools, return an empty operations array."""
    
    def _get_system_prompt(self) -> str:
        """Get the system prompt for the AI."""
        return """You are an expert at analyzing user workflows and converting them into MCP (Model Context Protocol) tool invocations.

Your task is to:
1. Understand the intent of the workflow from the recorded steps
2. Identify which MCP tools should be called
3. Extract the necessary parameters from the workflow steps and variables
4. Generate structured MCP operation calls

Be precise and only generate operations that clearly match the workflow intent. If the workflow is ambiguous or doesn't match available tools, return an empty operations array."""
    
    def _validate_operation(self, operation: Dict[str, Any]) -> bool:
        """Validate that an operation has the required structure."""
        required_fields = ['server', 'operation', 'parameters']
        return all(field in operation for field in required_fields)
